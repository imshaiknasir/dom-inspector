'use strict';

/* Browser lifecycle and page setup for the DOM Inspector MCP server.
 * The extension's content modules are injected verbatim into accessible frames, so
 * locator generation, validation, and repair run against the real page. */

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');
const { launchChromium, sourcePolicy, socketAllowed } = require('./browser-policy');

const ROOT = path.resolve(__dirname, '..', '..');

const SOURCE_FILES = [
  'src/content/util.js',
  'src/content/css.js',
  'src/content/xpath.js',
  'src/content/playwright.js',
  'src/content/formats.js',
  'src/content/validate.js',
  'src/content/repair.js'
].map((file) => path.join(ROOT, file));

const PROBE_FILE = path.join(__dirname, 'probe.js');

const buildBundle = () => {
  const sources = [...SOURCE_FILES, PROBE_FILE].map((file) => fs.readFileSync(file, 'utf8'));
  // A single expression keeps the injection independent of inline-script CSP.
  return '(() => {\n' + sources.join('\n;\n') + '\n;return globalThis.DIMCP;\n})()';
};

const BUNDLE = buildBundle();

let browserPromise = null;

const getBrowser = async () => {
  if (!browserPromise) {
    browserPromise = launchChromium(chromium).then((browser) => {
      browser.on('disconnected', () => { browserPromise = null; });
      return browser;
    }).catch((error) => {
      browserPromise = null;
      throw error;
    });
  }
  return browserPromise;
};

const closeBrowser = async () => {
  if (!browserPromise) return;
  const pending = browserPromise;
  browserPromise = null;
  try {
    const browser = await pending;
    await browser.close();
  } catch (_) {
    /* the browser was never started or already closed */
  }
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const frameAccess = new WeakMap();

/* A frame reached only through cross-origin ancestors cannot be addressed by
 * a top-level locator, so treat it as out of scope rather than return a
 * locator that would not resolve in a test runner. */
const frameIsAccessible = async (frame) => {
  const cached = frameAccess.get(frame);
  const url = frame.url();
  if (cached && cached.url === url) return cached.accessible;
  let accessible = false;
  try {
    accessible = await frame.evaluate(() => !!window.frameElement);
  } catch (_) {
    accessible = false;
  }
  frameAccess.set(frame, { url, accessible });
  return accessible;
};

const usableFrames = async (page) => {
  const main = page.mainFrame();
  const out = [main];
  for (const frame of page.frames()) {
    if (frame === main) continue;
    let node = frame;
    let accessible = true;
    while (node && node !== main) {
      if (!(await frameIsAccessible(node))) {
        accessible = false;
        break;
      }
      node = node.parentFrame();
    }
    if (accessible) out.push(frame);
  }
  return out;
};

const injectFrame = async (frame) => {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const ready = await frame.evaluate(() => !!(globalThis.DI && DI.repair && globalThis.DIMCP));
      if (ready) return;
      await frame.evaluate(BUNDLE);
      return;
    } catch (error) {
      if (attempt === 1) throw new Error(`Could not inject locator modules into ${frame.url()}: ${error.message}`);
      await sleep(50);
    }
  }
};

/* Late or lazily created frames may miss the eager injection pass. Retry
 * once after injecting the shared modules into that frame. */
const evaluateFrame = async (frame, fn, arg) => {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await frame.evaluate(fn, arg);
    } catch (error) {
      if (attempt === 1) throw error;
      try { await injectFrame(frame); } catch (_) { /* still try the call once more */ }
      await sleep(50);
    }
  }
  return undefined;
};

const waitForStableFrames = async (page, timeoutMs = 2000) => {
  const deadline = Date.now() + timeoutMs;
  let previous = -1;
  let stable = 0;
  while (Date.now() < deadline) {
    const count = page.frames().length;
    if (count === previous) stable += 1;
    else stable = 0;
    previous = count;
    if (stable >= 2) return;
    await sleep(50);
  }
};

const injectAllFrames = async (page) => {
  await waitForStableFrames(page);
  for (const frame of await usableFrames(page)) await injectFrame(frame);
};

const normalizeWaitUntil = (waitUntil) => {
  if (!waitUntil) return 'domcontentloaded';
  return ['load', 'domcontentloaded', 'networkidle', 'commit'].includes(waitUntil) ? waitUntil : 'domcontentloaded';
};

/**
 * Use a fresh browser context for state separation. Request routing reduces
 * accidental access but cannot confine a hostile page or guarantee egress.
 */
const withPage = async (input, fn) => {
  const policy = sourcePolicy(input);
  const browser = await getBrowser();
  const context = await browser.newContext({
    offline: policy.offline,
    serviceWorkers: 'block',
    acceptDownloads: false,
    viewport: {
      width: input.viewport && input.viewport.width ? input.viewport.width : 1280,
      height: input.viewport && input.viewport.height ? input.viewport.height : 800
    }
  });
  try {
    await context.route('**/*', route => policy.allows(route.request().url())
      ? route.continue() : route.abort('blockedbyclient'));
    await context.routeWebSocket('**/*', socket => {
      if (socketAllowed(policy, socket.url())) socket.connectToServer();
      else return socket.close();
    });
    const page = await context.newPage();
    const timeout = input.timeoutMs || 15000;
    page.setDefaultTimeout(timeout);
    page.setDefaultNavigationTimeout(timeout);
    const checkDestination = () => {
      // Playwright can follow a redirect without another route callback.
      // Check before analysis and again before returning any page data.
      if (policy.offline ? page.url() !== 'about:blank' : !policy.allows(page.url())) {
        throw new Error('Navigation left the allowed MCP source. No analysis returned.');
      }
    };
    if (policy.offline) {
      await page.setContent(input.html, { waitUntil: normalizeWaitUntil(input.waitUntil), timeout });
    } else {
      await page.goto(policy.url, { waitUntil: normalizeWaitUntil(input.waitUntil), timeout });
    }
    checkDestination();
    await injectAllFrames(page);
    const result = await fn(page);
    checkDestination();
    return result;
  } finally {
    await context.close().catch(() => {});
  }
};

/**
 * Locate a target in the first frame that contains it and analyze the element
 * there, so frame-aware Playwright locators are generated in their own frame.
 */
const findTarget = async (page, target) => {
  const limit = Number.isInteger(target.maxCandidates) ? target.maxCandidates : 12;
  let lastError = null;
  for (const frame of await usableFrames(page)) {
    const isMain = frame === page.mainFrame();
    if (target.coordinates && !isMain) continue;
    let result;
    try {
      result = await evaluateFrame(frame, ({ target: raw, limit: max }) =>
        globalThis.DIMCP.analyzeTarget(raw, max), { target, limit });
    } catch (error) {
      lastError = error;
      continue;
    }
    if (result && result.found) {
      return {
        frame,
        frameIndex: isMain ? 0 : page.frames().indexOf(frame),
        matchCount: result.matchCount,
        selectedIndex: result.selectedIndex,
        type: result.type,
        analysis: result.analysis
      };
    }
    if (result && result.error) lastError = new Error(result.error);
  }
  const error = new Error(
    target.coordinates
      ? `No element found at (${target.coordinates.x}, ${target.coordinates.y})`
      : 'No element matched the target'
  );
  if (lastError) error.cause = lastError;
  throw error;
};

// The page resolver walks accessible documents once. Calling it again
// inside each frame would double-count matches found by its fallback.
const verifyInPage = async (page, type, locator, maxMatches) => {
  const result = await evaluateFrame(page.mainFrame(), args =>
    globalThis.DIMCP.verify(args.type, args.locator, args.maxMatches), { type, locator, maxMatches });
  return {
    ...result,
    scope: result.type === 'playwright' ? 'main-frame' : 'accessible-frames',
    frame: result.unique ? result.matches[0]?.frame || null : null
  };
};

const healInPage = async (page, locator, type, index, prefer) => {
  let last = null;
  for (const frame of await usableFrames(page)) {
    let result;
    try {
      result = await evaluateFrame(frame, ({ locator: rawLocator, type: rawType, index: at, prefer: chosen }) =>
        globalThis.DIMCP.heal(rawLocator, rawType, at, chosen), { locator, type, index, prefer });
    } catch (error) {
      last = { ok: false, status: 'error', error: error.message };
      continue;
    }
    if (result && (result.status !== 'not-found' || result.repair)) {
      return { ...result, frame: frame === page.mainFrame() ? null : frame.url() };
    }
    last = result;
  }
  return last || { ok: false, status: 'not-found', error: 'No matching element found' };
};

const listInPage = async (page, selector, limit, includeHidden) => {
  const elements = [];
  let total = 0;
  let framesScanned = 0;
  const errors = [];
  for (const frame of await usableFrames(page)) {
    const remaining = limit - elements.length;
    let result;
    try {
      result = await evaluateFrame(frame, ({ selector: rawSelector, limit: max, includeHidden: hidden }) =>
        globalThis.DIMCP.list(rawSelector, Math.max(1, max), hidden),
      { selector, limit: remaining > 0 ? remaining : 1, includeHidden });
    } catch (_) {
      continue;
    }
    framesScanned += 1;
    if (result.error) errors.push(result.error);
    total += result.count;
    if (remaining <= 0) continue;
    for (const element of result.elements.slice(0, remaining)) {
      elements.push({
        ...element,
        index: elements.length + 1,
        frame: frame === page.mainFrame() ? null : frame.url()
      });
    }
  }
  return { total, elements, framesScanned, selector, errors };
};

const pageObjectInPage = async (page, formSelector, limit, includeHidden) =>
  evaluateFrame(page.mainFrame(), args => globalThis.DIMCP.pageObject(args.formSelector, args.limit, args.includeHidden),
    { formSelector, limit, includeHidden });

module.exports = {
  ROOT,
  SOURCE_FILES,
  BUNDLE,
  getBrowser,
  closeBrowser,
  withPage,
  findTarget,
  verifyInPage,
  healInPage,
  listInPage,
  pageObjectInPage
};
