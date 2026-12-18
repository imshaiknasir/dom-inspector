'use strict';

const { test, expect } = require('@playwright/test');
const { chromium } = require('playwright-core');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const FIXTURE = path.join(ROOT, 'tests', 'fixture.html');

const collectErrors = (page, label, sink) => {
  page.on('pageerror', (error) => sink.push(`${label} pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    if (/favicon/i.test(text)) return;
    sink.push(`${label} console: ${text}`);
  });
};

let context;
let server;
let crossOriginServer;
let crossOriginURL;
let baseURL;
let userDataDir;
let extensionId;
let extensionPage;
let fixturePage;
let fixtureTabId;
const errors = [];

const waitFor = async (fn, timeout = 5000, interval = 100) => {
  const deadline = Date.now() + timeout;
  let last;
  while (Date.now() < deadline) {
    last = await fn();
    if (last) return last;
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
  return last;
};

// A second test tab can share the same URL prefix. Always address A by ID.
const sendToFixture = (message, options) => extensionPage.evaluate(async ({ tabId, message, options }) => {
  try {
    return await chrome.tabs.sendMessage(tabId, message, options);
  } catch (error) {
    return { error: error.message };
  }
}, { tabId: fixtureTabId, message, options });

const fixtureLastPayload = () => extensionPage.evaluate(async (tabId) => {
  const key = `di:lastPick:${tabId}`;
  const data = await chrome.storage.session.get(key);
  return data[key]?.payload || null;
}, fixtureTabId);

const startPicking = async () => {
  await fixturePage.bringToFront();
  const start = await sendToFixture({ type: 'DI_START' });
  expect(start.ok).toBe(true);
};

const clickElement = async (locator) => {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  expect(box).toBeTruthy();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await fixturePage.mouse.move(x, y);
  await fixturePage.mouse.click(x, y);
};

/** Check one broken selector and one valid selector in the healing panel. */
const startHealingExample = async () => {
  await fixturePage.goto(baseURL);
  await fixturePage.waitForLoadState('domcontentloaded');
  await fixturePage.bringToFront();
  const ready = await waitFor(async () => {
    const response = await sendToFixture({ type: 'DI_PING' }, { frameId: 0 });
    return response && response.ok ? response : null;
  }, 10000);
  expect(ready).toBeTruthy();
  await extensionPage.evaluate(() => {
    const input = document.getElementById('di-heal-input');
    input.value = '#sav\n#save';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('di-heal-check').click();
  });

  await expect.poll(() => extensionPage.evaluate(() => {
    const rows = [...document.querySelectorAll('#di-heal-results .heal-row')];
    return rows.length === 2 && rows.every((row) => !/status-(pending|checking)/.test(row.className));
  }), { timeout: 15000 }).toBe(true);
};

/** Ask for verified fixes and wait for every healing row to settle. */
const applyHealingFix = async () => {
  await expect(extensionPage.locator('#di-heal-fix')).toBeEnabled({ timeout: 15000 });
  await extensionPage.evaluate(() => document.getElementById('di-heal-fix').click());
  // The operation marks the panel busy before awaiting the page URL, but does
  // not mark its first row checking until afterwards. Waiting on rows alone
  // can therefore return before verification has started.
  await expect(extensionPage.locator('#di-heal-input')).toBeEnabled({ timeout: 15000 });
};

test.beforeAll(async () => {
  const html = fs.readFileSync(FIXTURE);
  server = http.createServer((request, response) => {
    if (request.url === '/favicon.ico') {
      response.writeHead(204);
      response.end();
      return;
    }
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(html);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseURL = `http://127.0.0.1:${server.address().port}/`;
  crossOriginServer = http.createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end('<!doctype html><button id="cross-target" onclick="window.crossClicks++">Cross origin</button><script>window.crossClicks = 0;</script>');
  });
  await new Promise((resolve) => crossOriginServer.listen(0, '127.0.0.1', resolve));
  crossOriginURL = `http://127.0.0.1:${crossOriginServer.address().port}/`;


  userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dom-inspector-e2e-'));
  context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless: true,
    chromiumSandbox: true,
    timeout: 30000,
    args: [
      `--disable-extensions-except=${ROOT}`,
      `--load-extension=${ROOT}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-dev-shm-usage'
    ]
  });

  let worker = context.serviceWorkers()[0];
  if (!worker) {
    worker = await context.waitForEvent('serviceworker', { timeout: 20000 });
  }
  extensionId = new URL(worker.url()).host;
  expect(extensionId).toMatch(/^[a-p]{32}$/);

  extensionPage = await context.newPage();
  collectErrors(extensionPage, 'panel', errors);
  await extensionPage.goto(`chrome-extension://${extensionId}/src/panel/panel.html`);

  fixturePage = await context.newPage();
  collectErrors(fixturePage, 'fixture', errors);
  await fixturePage.goto(baseURL);
  await fixturePage.waitForLoadState('domcontentloaded');
  fixtureTabId = await extensionPage.evaluate(async (url) => {
    const tabs = await chrome.tabs.query({});
    return tabs.find((tab) => tab.url === url)?.id;
  }, baseURL);
  expect(fixtureTabId).toBeDefined();
});

test.afterAll(async () => {
  if (context) await context.close().catch(() => {});
  if (server) await new Promise((resolve) => server.close(resolve));
  if (crossOriginServer) await new Promise((resolve) => crossOriginServer.close(resolve));
  if (userDataDir) fs.rmSync(userDataDir, { recursive: true, force: true });
});

test('extension loads without runtime errors', async () => {
  await expect(extensionPage).toHaveTitle('DOM Inspector');
  await expect(extensionPage.locator('h1')).toHaveText('DOM Inspector');
  await expect(extensionPage.locator('#di-pick')).toBeVisible();
  await extensionPage.waitForTimeout(300);
  await expect(extensionPage.locator('#di-live-badge')).toBeHidden();
  await expect(extensionPage.locator('#di-ref-chip')).toBeHidden();

  const manifest = await extensionPage.evaluate(() => chrome.runtime.getManifest());
  expect(manifest.manifest_version).toBe(3);
  expect(manifest.name).toBe('DOM Inspector');
  expect(JSON.stringify(manifest)).not.toContain('SelectorsHub');

  expect(errors).toEqual([]);
});

test('panel sections collapse individually and in bulk', async () => {
  const toggle = extensionPage.locator('#di-tester-card .section-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(extensionPage.locator('#di-tester-body')).toBeHidden();

  await extensionPage.locator('#di-expand').click();
  await expect(extensionPage.locator('#di-expand')).toHaveText('Expand all');
  await expect(extensionPage.locator('#di-tester-card')).toHaveClass(/collapsed/);
  await expect(extensionPage.locator('#di-saved-card')).toHaveClass(/collapsed/);

  await extensionPage.locator('#di-expand').click();
  await expect(extensionPage.locator('#di-expand')).toHaveText('Collapse all');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(extensionPage.locator('#di-tester-body')).toBeVisible();

  await toggle.click();
  await extensionPage.waitForTimeout(300);
  await extensionPage.reload();
  await expect(extensionPage.locator('#di-tester-card .section-toggle')).toHaveAttribute('aria-expanded', 'false');
  await expect(extensionPage.locator('#di-tester-body')).toBeHidden();
  await extensionPage.locator('#di-expand').click();
  await expect(extensionPage.locator('#di-tester-body')).toBeVisible();
});

test('toolbar popup renders the last picked locators', async () => {
  const popup = await context.newPage();
  collectErrors(popup, 'popup', errors);
  await popup.goto(`chrome-extension://${extensionId}/src/popup/popup.html`);
  await expect(popup).toHaveTitle('DOM Inspector');
  await expect(popup.locator('#pop-pick')).toBeVisible();
  await expect(popup.locator('#pop-open')).toBeVisible();

  const payload = {
    url: 'https://example.test/',
    element: { tag: 'button', id: 'save', role: 'button', accessibleName: 'Save changes' },
    css: { best: { selector: '#save', count: 1, strategy: 'id' } },
    xpath: { best: { xpath: "//*[@id='save']", count: 1, strategy: 'id' }, absolute: '/html/body[1]/button[1]' },
    playwright: [{ selector: "page.getByTestId('save-btn')", count: 1, type: 'getByTestId' }]
  };
  await popup.evaluate(async (value) => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    await chrome.storage.session.set({ [`di:lastPick:${tab.id}`]: { payload: value, url: tab.url } });
  }, payload);
  await popup.locator('#pop-refresh').click();

  await expect(popup.locator('#pop-last-card')).toBeVisible();
  await expect(popup.locator('#pop-status')).toContainText('Last pick: button#save');
  await expect(popup.locator('#pop-last-element')).toContainText('#save');
  await expect(popup.locator('#pop-last-element')).toContainText('Save changes');
  await expect(popup.locator('#pop-last-url')).toHaveText('https://example.test/');
  const rows = await popup.locator('#pop-last-rows').innerText();
  expect(rows).toContain('#save');
  expect(rows).toContain("//*[@id='save']");
  expect(rows).toContain("getByTestId('save-btn')");
  expect(rows).toContain('/html/body[1]/button[1]');
  expect(await popup.locator('#pop-last-rows .loc-row').count()).toBe(4);
  await popup.locator('#pop-last-copy').click();
  await expect(popup.locator('#pop-status')).toContainText('Copied to clipboard');

  const saved = [
    { name: 'Main save', type: 'css', value: '#save', label: 'CSS', count: 1, savedAt: 2 },
    { name: 'Login', type: 'xpath', value: "//input", label: 'XPath', count: 3, savedAt: 1 }
  ];
  await popup.evaluate((entries) => chrome.storage.local.set({ 'di:panel:saved': entries }), saved);
  await popup.locator('#pop-refresh').click();
  await expect(popup.locator('#pop-saved-card')).toBeVisible();
  await expect(popup.locator('#pop-saved-meta')).toHaveText('2');
  expect(await popup.locator('#pop-saved-rows .loc-row').count()).toBe(2);
  await expect(popup.locator('#pop-saved-rows')).toContainText('#save');
  await expect(popup.locator('#pop-saved-rows')).toContainText('//input');
  const savedOrder = await popup.evaluate(() =>
    [...document.querySelectorAll('#pop-saved-rows .loc-row')].map((row) => row.textContent));
  expect(savedOrder[0]).toContain('Main save');
  expect(savedOrder[1]).toContain('Login');

  const moreSaved = Array.from({ length: 5 }, (_, index) => ({
    name: `Saved ${index}`, type: 'css', value: `#saved-${index}`, label: 'CSS', count: 1, savedAt: 10 + index
  }));
  await popup.evaluate((entries) => chrome.storage.local.set({ 'di:panel:saved': entries }), moreSaved);
  await popup.locator('#pop-refresh').click();
  await expect(popup.locator('#pop-saved-meta')).toHaveText('5');
  await expect(popup.locator('#pop-saved-rows .loc-row')).toHaveCount(4);
  await expect(popup.locator('#pop-saved-rows')).toContainText('#saved-4');

  const history = [
    { at: 20, type: 'css', value: '#old-save', count: 1 },
    { at: 10, type: 'xpath', value: '//div[@id="old"]', count: 2 },
    { at: 30, type: 'css', value: '#save', count: 1 },
    { at: 29, type: 'playwright', value: "page.getByRole('button')", count: 1 }
  ];
  await popup.evaluate((entries) => chrome.storage.session.set({ 'di:panel:history': entries }), history);
  await popup.locator('#pop-refresh').click();
  await expect(popup.locator('#pop-history-card')).toBeVisible();
  await expect(popup.locator('#pop-history-meta')).toHaveText('4');
  expect(await popup.locator('#pop-history-rows .loc-row').count()).toBe(3);
  const historyTexts = await popup.evaluate(() =>
    [...document.querySelectorAll('#pop-history-rows .loc-row')].map((row) => row.textContent)
  );
  expect(historyTexts.every((text) => !text.includes('https://'))).toBe(true);
  await expect(popup.locator('#pop-history-rows')).toContainText('#old-save');
  await expect(popup.locator('#pop-history-rows')).toContainText('//div[@id="old"]');
  await popup.locator('#pop-history-clear').click();
  await expect.poll(() => popup.evaluate(() =>
    document.getElementById('pop-history-card').hidden
  ), { timeout: 5000 }).toBe(true);
  expect(await popup.locator('#pop-history-rows .loc-row').count()).toBe(0);
  await expect(popup.locator('#pop-status')).toContainText('Pick history cleared');
  expect(await popup.evaluate(() => chrome.storage.session.get('di:panel:history'))).toEqual({});
  const keptSaved = await popup.evaluate(async () => {
    const data = await chrome.storage.local.get('di:panel:saved');
    return data['di:panel:saved'].length;
  });
  expect(keptSaved).toBe(5);

  const linkPayload = {
    url: 'https://example.test/docs',
    element: { tag: 'a', id: 'link' },
    css: { best: { selector: '#link', count: 1, strategy: 'id' } },
    xpath: { best: { xpath: "//*[@id='link']", count: 1, strategy: 'id' } },
    playwright: [{ selector: "page.getByText('Read the docs')", count: 1, type: 'getByText' }]
  };
  await popup.evaluate(async (value) => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    await chrome.storage.session.set({ [`di:lastPick:${tab.id}`]: { payload: value, url: tab.url } });
  }, linkPayload);
  await popup.keyboard.press('r');
  await expect(popup.locator('#pop-status')).toContainText('Last pick: a#link');
  await expect(popup.locator('#pop-last-rows')).toContainText('#link');

  await popup.evaluate(async () => {
    const all = await chrome.storage.session.get(null);
    await chrome.storage.session.remove(Object.keys(all).filter((key) => key.startsWith('di:lastPick')));
    await chrome.storage.local.remove('di:panel:saved');
  });
  await popup.reload();
  await expect(popup.locator('#pop-empty')).toBeVisible();
  await expect(popup.locator('#pop-last-card')).toBeHidden();
  await expect(popup.locator('#pop-history-card')).toBeHidden();
  await expect(popup.locator('#pop-saved-card')).toBeHidden();
  await expect(popup.locator('#pop-status')).toContainText('Pick an element');
  await popup.locator('body').press('c');
  await expect(popup.locator('#pop-status')).toContainText('No locators to copy');
  await popup.locator('body').press('t');
  await expect(popup.locator('#pop-status')).toContainText('Pick an element first');
  await popup.close();
});

test('popup history expands past four rows and collapses again', async () => {
  const popup = await context.newPage();
  collectErrors(popup, 'popup', errors);
  await popup.goto(`chrome-extension://${extensionId}/src/popup/popup.html`);

  const history = Array.from({ length: 6 }, (_, index) => ({
    at: 600 - index,
    type: 'css', value: `#recent-${index}`, count: 1
  }));
  await popup.evaluate(async (entries) => {
    const all = await chrome.storage.session.get(null);
    await chrome.storage.session.remove(Object.keys(all).filter((key) => key.startsWith('di:lastPick')));
    await chrome.storage.local.remove('di:panel:saved');
    await chrome.storage.session.set({ 'di:panel:history': entries });
  }, history);
  await popup.reload();

  await expect(popup.locator('#pop-history-card')).toBeVisible();
  await expect(popup.locator('#pop-empty')).toBeHidden();
  await expect(popup.locator('#pop-history-rows .loc-row')).toHaveCount(4);
  await expect(popup.locator('#pop-history-more')).toBeVisible();
  await expect(popup.locator('#pop-history-more')).toHaveText('Show all (6)');
  await expect(popup.locator('#pop-history-more')).toHaveAttribute('aria-expanded', 'false');

  await popup.locator('#pop-history-more').click();
  await expect(popup.locator('#pop-history-rows .loc-row')).toHaveCount(6);
  await expect(popup.locator('#pop-history-more')).toHaveText('Show less');
  await expect(popup.locator('#pop-history-more')).toHaveAttribute('aria-expanded', 'true');
  const order = await popup.evaluate(() =>
    [...document.querySelectorAll('#pop-history-rows .loc-row')].map((row) => row.textContent));
  expect(order[0]).toContain('#recent-0');
  expect(order[5]).toContain('#recent-5');

  await popup.locator('#pop-history-more').click();
  await expect(popup.locator('#pop-history-rows .loc-row')).toHaveCount(4);
  await expect(popup.locator('#pop-history-more')).toHaveAttribute('aria-expanded', 'false');

  await popup.evaluate(() => chrome.storage.session.remove('di:panel:history'));
  await popup.close();
});

test('content script answers the picker bridge', async () => {
  const ping = await waitFor(async () => {
    const response = await sendToFixture({ type: 'DI_PING' }, { frameId: 0 });
    return response && response.ok ? response : null;
  }, 10000);
  expect(ping).toMatchObject({ ok: true, picking: false, url: baseURL });
});

test('copy bridge fails cleanly before any context element is seen', async () => {
  const response = await sendToFixture({ type: 'DI_COPY_BEST' }, { frameId: 0 });
  expect(response).toMatchObject({ ok: false, error: 'No context element recorded' });
});

test('right-click copy bridge returns the best selector for the context element', async () => {
  await fixturePage.locator('#link').dispatchEvent('contextmenu', { bubbles: true, composed: true, button: 2 });
  const copied = await sendToFixture({ type: 'DI_COPY_BEST' }, { frameId: 0 });
  expect(copied).toMatchObject({ ok: true, value: '#link' });

  await fixturePage.locator('.rowbtn').first().dispatchEvent('contextmenu', { bubbles: true, composed: true, button: 2 });
  const duplicate = await sendToFixture({ type: 'DI_COPY_BEST' }, { frameId: 0 });
  expect(duplicate.ok).toBe(true);
  expect(duplicate.value).not.toBe('.rowbtn');
  const resolved = await sendToFixture({ type: 'DI_TEST', locatorType: 'auto', value: duplicate.value }, { frameId: 0 });
  expect(resolved).toMatchObject({ ok: true, count: 1 });

  await fixturePage.locator('#shadowbtn').dispatchEvent('contextmenu', { bubbles: true, composed: true, button: 2 });
  const shadowCopy = await sendToFixture({ type: 'DI_COPY_BEST' }, { frameId: 0 });
  expect(shadowCopy.ok).toBe(true);
  expect(shadowCopy.value).toMatch(/getBy(TestId|Role|Text)/);
  expect(shadowCopy.value).not.toBe('#shadowbtn');
  const shadowResolved = await sendToFixture({ type: 'DI_TEST', locatorType: 'auto', value: shadowCopy.value }, { frameId: 0 });
  expect(shadowResolved).toMatchObject({ ok: true, count: 1 });
});

test('repair bridge fixes single, batch and in-frame selectors', async () => {
  const single = await sendToFixture({ type: 'DI_FIX', value: '#sav' }, { frameId: 0 });
  expect(single).toMatchObject({ ok: true, fixed: '#save', count: 1, type: 'css' });
  expect(single.element).toMatchObject({ tag: 'button', id: 'save' });
  expect(single.locators.css).toBe('#save');

  const batch = await sendToFixture({ type: 'DI_FIX', values: ['#sav', '.does-not-exist-anywhere'] }, { frameId: 0 });
  expect(batch.ok).toBe(true);
  expect(batch.results.length).toBe(2);
  expect(batch.results[0]).toMatchObject({ ok: true, fixed: '#save' });
  expect(batch.results[1].ok).toBe(false);

  const frame = await sendToFixture({ type: 'DI_FIX', value: '#inne' }, { frameId: 0 });
  expect(frame).toMatchObject({ ok: true, repaired: true });
  expect(frame.element).toMatchObject({ tag: 'button', id: 'inner' });
  expect(frame.fixed).toBe('#inner');
});

test('context-menu copy targets the right-clicked iframe and returns a frameLocator', async () => {
  const frames = await extensionPage.evaluate(async (url) => {
    const tabs = await chrome.tabs.query({});
    const tab = tabs.find((candidate) => candidate.url && candidate.url.startsWith(url));
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      func: () => location.href
    });
    return results.map((entry) => ({ frameId: entry.frameId, url: entry.result }));
  }, baseURL);
  const inner = frames.find((entry) => entry.frameId !== 0);
  expect(inner).toBeTruthy();

  const frame = fixturePage.frames().find((candidate) => candidate !== fixturePage.mainFrame() && candidate.url() !== 'about:blank');
  expect(frame).toBeTruthy();
  await frame.locator('#inner').dispatchEvent('contextmenu', { bubbles: true, composed: true, button: 2 });

  const copied = await extensionPage.evaluate(async ({ url, frameId }) => {
    const tabs = await chrome.tabs.query({});
    const tab = tabs.find((candidate) => candidate.url && candidate.url.startsWith(url));
    return chrome.tabs.sendMessage(tab.id, { type: 'DI_COPY_BEST' }, { frameId });
  }, { url: baseURL, frameId: inner.frameId });
  expect(copied.ok).toBe(true);
  expect(copied.value).toContain('frameLocator');
  expect(copied.value).toContain("getByTestId('inner-btn')");

  const verified = await sendToFixture({ type: 'DI_TEST', locatorType: 'auto', value: copied.value }, { frameId: 0 });
  expect(verified).toMatchObject({ ok: true, count: 1 });
});

test('picker generates verified CSS, XPath, Playwright and Selenium locators', async () => {
  await fixturePage.bringToFront();
  await startPicking();
  await clickElement(fixturePage.locator('#save'));

  const payload = await waitFor(fixtureLastPayload, 10000);
  expect(payload).toBeTruthy();
  expect(payload.url).toBe(baseURL);
  expect(payload.element).toMatchObject({ tag: 'button', id: 'save' });

  expect(payload.css.best).toMatchObject({ selector: '#save', count: 1 });
  expect(payload.xpath.best).toMatchObject({ xpath: "//*[@id='save']", count: 1 });
  expect(payload.xpath.absolute).toMatch(/^\/html/);
  expect(payload.xpath.indexed).toMatchObject({ count: 1 });

  expect(payload.playwright.some((item) => item.selector.includes("getByTestId('save-btn')") && item.count === 1)).toBe(true);
  expect(payload.playwright.some((item) => item.selector.includes("getByRole('button'") && item.selector.includes('Save changes'))).toBe(true);
  expect(payload.selenium.some((item) => item.type === 'id' && item.value === 'save' && item.count === 1)).toBe(true);
  expect(payload.selenium.some((item) => item.type === 'cssSelector' && item.count === 1)).toBe(true);
  expect(payload.formats.some((item) => item.type === 'cypress-css' && item.code.includes("cy.get('#save')"))).toBe(true);
  expect(payload.formats.some((item) => item.type === 'testRigor' && item.code === '"Save changes"')).toBe(true);

  const overlay = await waitFor(() => fixturePage.evaluate(() => {
    const node = document.getElementById('di-picker-overlay');
    return node && node.classList.contains('di-picked') ? true : null;
  }), 3000);
  expect(overlay).toBe(true);

  const validated = await sendToFixture({ type: 'DI_TEST', locatorType: 'css', value: payload.css.best.selector, highlight: true }, { frameId: 0 });
  expect(validated).toMatchObject({ ok: true, type: 'css', count: 1 });

  const restored = await extensionPage.evaluate((tabId) =>
    chrome.runtime.sendMessage({ type: 'DI_GET_LAST', tabId }), fixtureTabId);
  expect(restored).toMatchObject({ ok: true });
  expect(restored.payload.css.best.selector).toBe(payload.css.best.selector);

});

test('panel shows a locator diff between two picks on the same page', async () => {
  await fixturePage.bringToFront();
  await startPicking();
  await clickElement(fixturePage.locator('#save'));
  await waitFor(async () => {
    const value = await fixtureLastPayload();
    return value && value.element.id === 'save';
  }, 10000);

  await startPicking();
  await clickElement(fixturePage.locator('#email'));
  await waitFor(async () => {
    const value = await fixtureLastPayload();
    return value && value.element.id === 'email';
  }, 10000);

  await expect.poll(() => extensionPage.evaluate(() =>
    document.getElementById('di-diff').hidden
  ), { timeout: 5000 }).toBe(false);
  await expect(extensionPage.locator('#di-diff-summary')).toContainText('Changes since previous pick');
  const text = await extensionPage.locator('#di-diff-body').evaluate((node) => node.textContent);
  expect(text).toContain('#save');
  expect(text).toContain('#email');
});

test('panel hides the diff when the top page changes', async () => {
  await fixturePage.bringToFront();
  await startPicking();
  await clickElement(fixturePage.locator('#save'));
  await waitFor(async () => {
    const value = await fixtureLastPayload();
    return value && value.element.id === 'save';
  }, 10000);

  await extensionPage.evaluate(() => {
    const input = document.getElementById('di-input');
    input.value = '#save';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const type = document.getElementById('di-type');
    type.value = 'css';
    type.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect.poll(() => extensionPage.evaluate(() => {
    const badge = document.getElementById('di-live-badge');
    return badge.hidden ? '' : badge.textContent;
  }), { timeout: 8000 }).toContain('css');

  await fixturePage.goto(baseURL + 'other-page');
  await fixturePage.waitForLoadState('domcontentloaded');
  await startPicking();
  await clickElement(fixturePage.locator('#email'));
  await waitFor(async () => {
    const value = await fixtureLastPayload();
    return value && value.element.id === 'email';
  }, 10000);

  await expect.poll(() => extensionPage.evaluate(() =>
    document.getElementById('di-diff').hidden
  ), { timeout: 5000 }).toBe(true);
  await expect.poll(() => extensionPage.evaluate(() =>
    document.getElementById('di-live-badge').hidden
  ), { timeout: 5000 }).toBe(true);

  await fixturePage.goto(baseURL);
  await fixturePage.waitForLoadState('domcontentloaded');
});

test('panel filters rows and exports picked locators as JSON', async () => {
  await fixturePage.bringToFront();
  await startPicking();
  await clickElement(fixturePage.locator('#save'));
  await waitFor(async () => {
    const value = await fixtureLastPayload();
    return value && value.element.id === 'save';
  }, 10000);
  await expect(extensionPage.locator('#di-css code').first()).toContainText('#save');
  await extensionPage.evaluate(() => {
    const filter = document.getElementById('di-filter');
    filter.value = '#save';
    filter.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(extensionPage.locator('#di-css code').first()).toContainText('#save');

  await extensionPage.locator('#di-filter').press('Escape');
  await expect(extensionPage.locator('#di-filter')).toHaveValue('');
  await expect(extensionPage.locator('#di-css code').first()).toContainText('#save');

  await extensionPage.evaluate(() => document.getElementById('di-info-copy').click());
  await expect(extensionPage.locator('#di-toast')).toContainText('Copied element summary');
  await extensionPage.evaluate(() => document.getElementById('di-css-copy').click());
  await expect(extensionPage.locator('#di-toast')).toContainText('Copied CSS locators');

  const downloadPromise = extensionPage.waitForEvent('download');
  await extensionPage.evaluate(() => document.getElementById('di-export').click());
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^dom-inspector-.*\.json$/);
  const report = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
  expect(report.extension).toBe('DOM Inspector');
  expect(report.page).toMatchObject({ url: baseURL, topUrl: baseURL });
  expect(report.element).toMatchObject({ tag: 'button', id: 'save' });
  expect(report.locators.some((row) => row.value === '#save')).toBe(true);
  expect(report.locators.some((row) => row.type === 'xpath' && row.value === "//*[@id='save']")).toBe(true);
});

test('panel filters locators by strategy', async () => {
  await fixturePage.bringToFront();
  await startPicking();
  await clickElement(fixturePage.locator('#save'));
  await waitFor(async () => {
    const value = await fixtureLastPayload();
    return value && value.element.id === 'save';
  }, 10000);
  await expect(extensionPage.locator('#di-css code').first()).toContainText('#save');

  await extensionPage.evaluate(() => {
    const select = document.getElementById('di-strategy');
    select.value = 'id';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(extensionPage.locator('#di-css code').first()).toContainText('#save');
  await expect(extensionPage.locator('#di-css')).not.toContainText('data-testid');

  await extensionPage.evaluate(() => {
    const select = document.getElementById('di-strategy');
    select.value = 'text';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-css code').length
  ), { timeout: 5000 }).toBe(0);
  await expect(extensionPage.locator('#di-css-copy')).toBeDisabled();

  await extensionPage.evaluate(() => {
    const select = document.getElementById('di-strategy');
    select.value = 'all';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-css code').length
  ), { timeout: 5000 }).toBeGreaterThan(0);
  await expect(extensionPage.locator('#di-css-copy')).toBeEnabled();
});

test('panel live tester badges valid and invalid locators as you type', async () => {
  await fixturePage.bringToFront();

  await extensionPage.evaluate(() => {
    const input = document.getElementById('di-input');
    input.value = '#save';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect.poll(() => extensionPage.evaluate(() => {
    const badge = document.getElementById('di-live-badge');
    return badge.hidden ? '' : badge.textContent;
  }), { timeout: 8000 }).toContain('css');

  await extensionPage.evaluate(() => {
    const input = document.getElementById('di-input');
    input.value = '#does-not-exist';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect.poll(() => extensionPage.evaluate(() => {
    const badge = document.getElementById('di-live-badge');
    return badge.hidden ? '' : badge.textContent;
  }), { timeout: 8000 }).toBe('0 matches');

  await extensionPage.evaluate(() => {
    const input = document.getElementById('di-input');
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect.poll(() => extensionPage.evaluate(() =>
    document.getElementById('di-live-badge').hidden
  ), { timeout: 5000 }).toBe(true);
});

test('panel driver template substitutes the picked CSS and XPath values', async () => {
  await fixturePage.bringToFront();
  await startPicking();
  await clickElement(fixturePage.locator('#save'));
  await waitFor(async () => {
    const value = await fixtureLastPayload();
    return value && value.element.id === 'save';
  }, 10000);

  await extensionPage.evaluate(() => {
    const input = document.getElementById('di-driver-template');
    input.value = 'driver.findElement(By.cssSelector("{selector}"))';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(extensionPage.locator('#di-driver-output')).toContainText('#save');
  await expect(extensionPage.locator('#di-driver-output')).toContainText('cssSelector');

  await extensionPage.evaluate(() => {
    const base = document.getElementById('di-driver-base');
    base.value = 'xpath';
    base.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(extensionPage.locator('#di-driver-output')).toContainText("//*[@id='save']");

  await expect(extensionPage.locator('#di-driver-copy')).toBeEnabled();
  await extensionPage.evaluate(() => document.getElementById('di-driver-copy').click());
  await expect(extensionPage.locator('#di-toast')).toContainText('Copied driver command');
});

test('picker reports shadow DOM and refuses shadow XPath', async () => {
  await startPicking();
  await clickElement(fixturePage.locator('#shadowbtn'));

  const payload = await waitFor(async () => {
    const value = await fixtureLastPayload();
    return value && value.element.id === 'shadowbtn' ? value : null;
  }, 10000);
  expect(payload).toBeTruthy();
  expect(payload.shadow.inShadow).toBe(true);
  expect(payload.shadow.hosts[0]).toMatchObject({ tag: 'div', id: 'host' });
  expect(payload.css.best).toMatchObject({ selector: '#shadowbtn', count: 1 });
  expect(payload.shadow.hostCss).toEqual(['#host']);
  expect(payload.xpath.best).toBe(null);
  expect(payload.xpath.absolute).toBe(null);
});

test('picker reports iframe depth and Playwright frameLocator', async () => {
  await extensionPage.evaluate(() => {
    const form = document.getElementById('di-pref-form');
    form.elements.history.checked = true;
    form.requestSubmit();
  });
  await expect.poll(async () => (await extensionPage.evaluate(() => chrome.storage.local.get('di:preferences')))['di:preferences']?.sessionHistory).toBe(true);
  const frame = fixturePage.frames().find((candidate) => candidate !== fixturePage.mainFrame() && candidate.url() !== 'about:blank');
  expect(frame).toBeTruthy();
  const inner = frame.locator('#inner');
  await inner.waitFor();
  await startPicking();
  await clickElement(inner);

  const payload = await waitFor(async () => {
    const value = await fixtureLastPayload();
    return value && value.element.id === 'inner' ? value : null;
  }, 10000);
  expect(payload).toBeTruthy();
  expect(payload.frame.depth).toBe(1);
  expect(payload.frame.chain[0]).toMatchObject({ tag: 'iframe', id: 'frame' });
  expect(payload.playwright.some((item) => item.selector.includes('frameLocator(') && item.selector.includes("getByTestId('inner-btn')"))).toBe(true);
  await expect.poll(() => extensionPage.evaluate(() =>
    document.getElementById('di-info').textContent
  ), { timeout: 5000 }).toContain(baseURL);

  await expect.poll(async () => extensionPage.evaluate(async () => {
    const data = await chrome.storage.session.get('di:panel:history');
    return (data['di:panel:history'] || []).length;
  }), { timeout: 5000 }).toBeGreaterThan(0);
  const historyEntry = await extensionPage.evaluate(async () => (await chrome.storage.session.get('di:panel:history'))['di:panel:history'][0]);
  expect(Object.keys(historyEntry).sort()).toEqual(['at', 'value', 'count', 'type'].sort());
  expect(JSON.stringify(historyEntry)).not.toContain(baseURL);
  await extensionPage.evaluate(() => {
    const form = document.getElementById('di-pref-form');
    form.elements.history.checked = false;
    form.requestSubmit();
  });

  await extensionPage.evaluate(() => {
    const button = document.querySelector('#di-css .icon-btn[data-save-key]');
    if (button) button.click();
  });
  await expect.poll(async () => extensionPage.evaluate(async () => {
    const data = await chrome.storage.local.get('di:panel:saved');
    return (data['di:panel:saved'] || [])[0] ? data['di:panel:saved'][0].url : '';
  }), { timeout: 5000 }).toBe(baseURL);
  await extensionPage.evaluate(() => chrome.storage.local.remove('di:panel:saved'));

  const stop = await sendToFixture({ type: 'DI_STOP' });
  expect(stop.ok).toBe(true);
  const removed = await waitFor(() => fixturePage.evaluate(() => !document.getElementById('di-picker-overlay')), 3000);
  expect(removed).toBe(true);
});

test('continuous picking survives multiple picks and Escape cancels it', async () => {
  await startPicking();
  const continuous = await sendToFixture({ type: 'DI_START', continuous: true });
  expect(continuous.ok).toBe(true);

  await clickElement(fixturePage.locator('#save'));
  await expect.poll(async () => {
    const value = await fixtureLastPayload();
    return value && value.element.id;
  }, { timeout: 5000 }).toBe('save');

  await clickElement(fixturePage.locator('#shadowbtn'));
  await expect.poll(async () => {
    const value = await fixtureLastPayload();
    return value && value.element.id;
  }, { timeout: 5000 }).toBe('shadowbtn');

  await fixturePage.keyboard.press('Escape');
  await expect.poll(() => fixturePage.evaluate(() => !document.getElementById('di-picker-overlay')), { timeout: 5000 }).toBe(true);
});

test('picker overlay follows nested scroll containers', async () => {
  await fixturePage.goto(baseURL);
  await fixturePage.waitForLoadState('domcontentloaded');
  await fixturePage.bringToFront();
  try {
    await fixturePage.evaluate(() => {
      const scroller = document.createElement('div');
      scroller.id = 'di-scroll-box';
      scroller.style.cssText = 'height:120px;overflow:auto;border:1px solid #ccc';
      const before = document.createElement('div');
      before.style.height = '10px';
      const target = document.createElement('button');
      target.id = 'di-scroll-target';
      target.textContent = 'Scroll target';
      const after = document.createElement('div');
      after.style.height = '400px';
      scroller.append(before, target, after);
      document.body.prepend(scroller);
    });
    await startPicking();
    const box = await fixturePage.locator('#di-scroll-target').boundingBox();
    expect(box).toBeTruthy();
    await fixturePage.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const before = await fixturePage.evaluate(() =>
      document.getElementById('di-picker-overlay').style.transform);
    expect(before).toContain('translate');

    await fixturePage.evaluate(() => { document.getElementById('di-scroll-box').scrollTop = 150; });
    await expect.poll(() => fixturePage.evaluate(() => {
      const overlay = document.getElementById('di-picker-overlay');
      return overlay ? overlay.style.transform : '';
    }), { timeout: 5000 }).not.toBe(before);
  } finally {
    await extensionPage.evaluate(async () => {
      const tabs = await chrome.tabs.query({});
      const tab = tabs.find((candidate) => candidate.url && candidate.url.startsWith('http://127.0.0.1'));
      if (tab) await chrome.tabs.sendMessage(tab.id, { type: 'DI_STOP' }).catch(() => {});
    });
    await fixturePage.evaluate(() => {
      const scroller = document.getElementById('di-scroll-box');
      if (scroller) scroller.remove();
    });
  }
});

test('reference mode adds axes locators to the next pick', async () => {
  await fixturePage.bringToFront();
  const referenceStart = await sendToFixture({ type: 'DI_START', mode: 'reference' });
  expect(referenceStart.ok).toBe(true);
  await clickElement(fixturePage.locator('label[for="email"]'));
  await expect.poll(() => extensionPage.evaluate(() => {
    const chip = document.getElementById('di-ref-chip');
    return chip.hidden ? '' : chip.textContent;
  }), { timeout: 6000 }).toContain('label');
  await expect.poll(async () => {
    const ping = await sendToFixture({ type: 'DI_PING' }, { frameId: 0 });
    return ping && ping.picking;
  }, { timeout: 6000 }).toBe(true);

  await clickElement(fixturePage.locator('#email'));

  const payload = await waitFor(async () => {
    const value = await fixtureLastPayload();
    return value && value.element.id === 'email' ? value : null;
  }, 10000);
  expect(payload).toBeTruthy();
  expect(payload.reference).toMatchObject({ tag: 'label', text: 'Email address' });
  expect(payload.axes.length).toBeGreaterThan(0);
  expect(payload.axes.some((axis) => axis.strategy === 'following-sibling' && axis.count > 0)).toBe(true);
  await sendToFixture({ type: 'DI_STOP' });
});

test('panel tester validates, highlights and clears a locator', async () => {
  await fixturePage.bringToFront();
  await extensionPage.evaluate(() => {
    const input = document.getElementById('di-input');
    input.value = '#save';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const type = document.getElementById('di-type');
    type.value = 'css';
    type.dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('di-test').click();
  });

  await expect.poll(() => extensionPage.evaluate(() =>
    document.getElementById('di-result').textContent
  ), { timeout: 5000 }).toMatch(/valid/i);
  await expect.poll(() => extensionPage.evaluate(() =>
    document.getElementById('di-result').textContent
  ), { timeout: 5000 }).toContain('1 match');

  await expect(fixturePage.locator('#save')).toHaveCSS('outline-width', '2px');
  await expect(fixturePage.locator('#save')).toHaveCSS('outline-style', 'solid');

  await extensionPage.evaluate(() => document.getElementById('di-clear').click());
  await expect.poll(() => fixturePage.evaluate(() =>
    document.getElementById('save').style.outline
  ), { timeout: 5000 }).toBe('');

  await extensionPage.evaluate(() => {
    const input = document.getElementById('di-input');
    input.value = '#does-not-exist';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('di-test').click();
  });
  await expect.poll(() => extensionPage.evaluate(() =>
    document.getElementById('di-result').textContent
  ), { timeout: 5000 }).toMatch(/0 matches/i);
});

test('panel tester resolves CSS selectors inside same-origin frames', async () => {
  await fixturePage.bringToFront();
  const frame = fixturePage.frames().find((item) => item !== fixturePage.mainFrame());
  await frame.waitForSelector('#inner');

  await extensionPage.evaluate(() => {
    const input = document.getElementById('di-input');
    input.value = '#inner';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const type = document.getElementById('di-type');
    type.value = 'css';
    type.dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('di-test').click();
  });

  await expect.poll(() => extensionPage.evaluate(() =>
    document.getElementById('di-result').textContent
  ), { timeout: 5000 }).toContain('Valid CSS: 1 match');

  await extensionPage.evaluate(() => {
    const input = document.getElementById('di-input');
    input.value = "page.locator('text=Save changes')";
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const type = document.getElementById('di-type');
    type.value = 'auto';
    type.dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('di-test').click();
  });
  await expect.poll(() => extensionPage.evaluate(() =>
    document.getElementById('di-result').textContent
  ), { timeout: 5000 }).toContain('Valid PLAYWRIGHT: 1 match');

  await extensionPage.evaluate(() => document.getElementById('di-clear').click());
});

test('panel ignores a late live check after the input is cleared', async () => {
  await extensionPage.evaluate(() => {
    window.__diSendMessage = chrome.tabs.sendMessage.bind(chrome.tabs);
    chrome.tabs.sendMessage = (...args) => new Promise((resolve, reject) => {
      setTimeout(() => window.__diSendMessage(...args).then(resolve, reject), 400);
    });
    const input = document.getElementById('di-input');
    input.value = '#save';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  try {
    await extensionPage.waitForTimeout(120);
    await extensionPage.evaluate(() => {
      const input = document.getElementById('di-input');
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await extensionPage.waitForTimeout(900);
    await expect(extensionPage.locator('#di-live-badge')).toBeHidden();
  } finally {
    await extensionPage.evaluate(() => {
      if (window.__diSendMessage) chrome.tabs.sendMessage = window.__diSendMessage;
      delete window.__diSendMessage;
    });
  }
});

test('panel locks action buttons while an action runs', async () => {
  await fixturePage.bringToFront();
  await extensionPage.evaluate(() => {
    window.__diExecute = chrome.scripting.executeScript.bind(chrome.scripting);
    chrome.scripting.executeScript = (...args) => new Promise((resolve, reject) => {
      setTimeout(() => window.__diExecute(...args).then(resolve, reject), 400);
    });
    const input = document.getElementById('di-input');
    input.value = '#save';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const type = document.getElementById('di-type');
    type.value = 'css';
    type.dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('di-click').click();
  });
  try {
    await expect.poll(() => extensionPage.evaluate(() => ({
      click: document.getElementById('di-click').disabled,
      hover: document.getElementById('di-hover').disabled,
      type: document.getElementById('di-type-action').disabled
    })), { timeout: 3000 }).toEqual({ click: true, hover: true, type: true });
    await expect(extensionPage.locator('#di-result')).toContainText('Clicked <button>', { timeout: 10000 });
    await expect.poll(() => extensionPage.evaluate(() => document.getElementById('di-click').disabled), { timeout: 3000 }).toBe(false);
  } finally {
    await extensionPage.evaluate(() => {
      if (window.__diExecute) chrome.scripting.executeScript = window.__diExecute;
      delete window.__diExecute;
    });
  }
});

test('panel action runner types, reports success and handles no matches', async () => {
  await fixturePage.bringToFront();
  await extensionPage.evaluate(() => {
    const input = document.getElementById('di-input');
    input.value = '#email';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const type = document.getElementById('di-type');
    type.value = 'css';
    type.dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('di-type-text').value = 'runner@example.com';
    document.getElementById('di-type-action').click();
  });
  await expect.poll(() => fixturePage.evaluate(() => document.getElementById('email').value), { timeout: 8000 }).toBe('runner@example.com');
  await expect(extensionPage.locator('#di-result')).toContainText('Typed into <input>');
  await expect(extensionPage.locator('#di-status')).toContainText('Typed into <input>');

  await extensionPage.evaluate(() => {
    const input = document.getElementById('di-input');
    input.value = '#does-not-exist';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('di-click').click();
  });
  await expect(extensionPage.locator('#di-result')).toContainText('No elements matched');
  await expect(extensionPage.locator('#di-status')).toContainText('No elements matched');

  const frame = fixturePage.frames().find((candidate) => candidate !== fixturePage.mainFrame() && candidate.url() !== 'about:blank');
  await frame.waitForSelector('#inner');
  await frame.evaluate(() => {
    window.__diClicked = 0;
    document.getElementById('inner').addEventListener('click', () => { window.__diClicked += 1; });
  });
  await extensionPage.evaluate(() => {
    const input = document.getElementById('di-input');
    input.value = "page.frameLocator('#frame').getByTestId('inner-btn')";
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const type = document.getElementById('di-type');
    type.value = 'auto';
    type.dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('di-click').click();
  });
  await expect.poll(() => frame.evaluate(() => window.__diClicked), { timeout: 8000 }).toBe(1);
  await expect(extensionPage.locator('#di-result')).toContainText('Clicked <button>');

  await extensionPage.evaluate(() => {
    const input = document.getElementById('di-input');
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
});

test('panel tester Fix repairs, accepts valid and reports unfixable locators', async () => {
  await fixturePage.bringToFront();

  await extensionPage.evaluate(() => {
    const input = document.getElementById('di-input');
    input.value = '#sav';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('di-fix').click();
  });
  await expect.poll(() => extensionPage.evaluate(() =>
    document.getElementById('di-input').value
  ), { timeout: 5000 }).toBe('#save');
  await expect.poll(() => extensionPage.evaluate(() =>
    document.getElementById('di-result').textContent
  ), { timeout: 5000 }).toContain('1 match');

  await extensionPage.evaluate(() => {
    const input = document.getElementById('di-input');
    input.value = '#save';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('di-fix').click();
  });
  await expect.poll(() => extensionPage.evaluate(() =>
    document.getElementById('di-input').value
  ), { timeout: 5000 }).toBe('#save');
  await expect.poll(() => extensionPage.evaluate(() =>
    document.getElementById('di-result').textContent
  ), { timeout: 5000 }).toMatch(/valid/i);

  await extensionPage.evaluate(() => {
    const input = document.getElementById('di-input');
    input.value = '.definitely-not-here';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('di-fix').click();
  });
  await expect.poll(() => extensionPage.evaluate(() =>
    document.getElementById('di-result').textContent
  ), { timeout: 5000 }).toMatch(/could not fix/i);
});

test('panel exports saved locators as a Playwright POM snippet', async () => {
  const saved = [
    {
      id: 'pom-1', key: 'pw::save', name: 'Save button', type: 'playwright',
      value: "page.getByTestId('save-btn')", testType: 'playwright', testValue: "page.getByTestId('save-btn')", count: 1
    },
    {
      id: 'pom-2', key: 'css::save-link', name: 'Save CSS', type: 'css',
      value: '#link', testType: 'css', testValue: '#link', count: 1
    },
    {
      id: 'pom-3', key: 'pw::dup', name: 'Save button', type: 'playwright',
      value: "page.getByRole('button')", testType: 'playwright', testValue: "page.getByRole('button')", count: 2
    },
    {
      id: 'pom-4', key: 'pw::reserved', name: 'constructor', type: 'playwright',
      value: "page.getByText('Hi')", testType: 'playwright', testValue: "page.getByText('Hi')", count: 1
    }
  ];
  await extensionPage.evaluate((entries) => chrome.storage.local.set({ 'di:panel:saved': entries }), saved);
  await extensionPage.reload();
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 10000 }).toBe(4);

  const downloadPromise = extensionPage.waitForEvent('download');
  await extensionPage.evaluate(() => document.getElementById('di-saved-pom').click());
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^dom-inspector-page-locators-.*\.js$/);
  const source = fs.readFileSync(await download.path(), 'utf8');
  expect(source).toContain('export class PageLocators');
  expect(source).toContain('this.page = page;');
  expect(source).toContain('saveButton()');
  expect(source).toContain("this.page.getByTestId('save-btn')");
  expect(source).toContain('saveButton2()');
  expect(source).toContain('saveCSS()');
  expect(source).toContain('this.page.locator("#link")');
  expect(source).toContain('locatorConstructor()');
  expect(source).not.toMatch(/\bconstructor\(\) \{/);
});

test('panel POM export sanitises comment labels and the page field', async () => {
  const saved = [
    {
      id: 'pom-unsafe', key: 'css::#save', name: 'Bad */ name', type: 'css',
      value: '#save', testType: 'css', testValue: '#save', count: 1
    },
    {
      id: 'pom-page', key: 'css::#link', name: 'page', type: 'css',
      value: '#link', testType: 'css', testValue: '#link', count: 1
    },
    {
      id: 'pom-then', key: 'css::#email', name: 'then', type: 'css',
      value: '#email', testType: 'css', testValue: '#email', count: 1
    },
    {
      id: 'pom-newline', key: 'css::#title', name: 'Line\nBreak', type: 'css',
      value: '#title', testType: 'css', testValue: '#title', count: 1
    }
  ];
  await extensionPage.evaluate((entries) => chrome.storage.local.set({ 'di:panel:saved': entries }), saved);
  await extensionPage.reload();
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 10000 }).toBe(4);

  const downloadPromise = extensionPage.waitForEvent('download');
  await extensionPage.evaluate(() => document.getElementById('di-saved-pom').click());
  const download = await downloadPromise;
  const source = fs.readFileSync(await download.path(), 'utf8');
  await extensionPage.evaluate(() => chrome.storage.local.remove('di:panel:saved'));

  expect(source).not.toContain('Bad */ name');
  expect(source).not.toMatch(/^\s{2}page\(\)/m);
  expect(source).not.toMatch(/^\s{2}then\(\)/m);
  expect(source).toContain('Line Break');
  expect(source).not.toContain('Line\nBreak');
  const body = source.replace('export class PageLocators', 'class PageLocators');
  expect(() => new Function(body + '; return PageLocators;')).not.toThrow();
});

test('panel disables POM export until a testable locator exists', async () => {
  const snippet = { id: 'snippet', key: 'testrigor::Save', name: 'Snippet', type: 'testrigor', value: 'Save' };
  await extensionPage.evaluate((rows) => chrome.storage.local.set({ 'di:panel:saved': rows }), [snippet]);
  await extensionPage.reload();
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 10000 }).toBe(1);
  await expect(extensionPage.locator('#di-saved-pom')).toBeDisabled();
  await expect(extensionPage.locator('#di-saved-import')).toBeEnabled();

  const testable = {
    id: 'testable', key: 'css::#save', name: 'Testable', type: 'css', value: '#save',
    testType: 'css', testValue: '#save', count: 1
  };
  await extensionPage.evaluate((rows) => chrome.storage.local.set({ 'di:panel:saved': rows }), [snippet, testable]);
  await extensionPage.reload();
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 10000 }).toBe(2);
  await expect(extensionPage.locator('#di-saved-pom')).toBeEnabled();
  await extensionPage.evaluate(() => chrome.storage.local.remove('di:panel:saved'));
});

test('panel imports saved locators from JSON and skips duplicates', async () => {
  await extensionPage.evaluate(() => chrome.storage.local.remove('di:panel:saved'));
  await extensionPage.reload();
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 10000 }).toBe(0);

  const payload = {
    saved: [
      {
        key: 'css::#save', type: 'css', value: '#save', name: 'Imported save', scope: 'CSS',
        testType: 'css', testValue: '#save', count: 1
      }
    ]
  };
  await extensionPage.locator('#di-saved-import-file').setInputFiles({
    name: 'saved.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(payload))
  });
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 10000 }).toBe(1);
  await expect(extensionPage.locator('#di-toast')).toContainText('Imported 1 saved locator');
  const stored = await extensionPage.evaluate(async () => {
    const data = await chrome.storage.local.get('di:panel:saved');
    return data['di:panel:saved'];
  });
  expect(stored.length).toBe(1);
  expect(stored[0]).toMatchObject({ key: 'css::#save', type: 'css', value: '#save' });

  await extensionPage.locator('#di-saved-import-file').setInputFiles({
    name: 'saved.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(payload))
  });
  await expect(extensionPage.locator('#di-toast')).toContainText('No new saved locators to import');
  expect(await extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  )).toBe(1);

  const rekeyed = {
    saved: [
      {
        key: 'imported-renamed', type: 'css', value: '#save', name: 'Same target, new key',
        scope: 'CSS', testType: 'css', testValue: '#save', count: 1
      }
    ]
  };
  await extensionPage.locator('#di-saved-import-file').setInputFiles({
    name: 'rekeyed.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(rekeyed))
  });
  await expect(extensionPage.locator('#di-toast')).toContainText('No new saved locators to import');
  expect(await extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  )).toBe(1);

  const csv = [
    'name,scope,type,value,testType,testValue,count,url,savedAt',
    'CSV locator,CSS,css,#link,css,#link,1,https://example.test/,'
  ].join('\n');
  await extensionPage.locator('#di-saved-import-file').setInputFiles({
    name: 'saved.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv)
  });
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 10000 }).toBe(2);
  await expect(extensionPage.locator('#di-toast')).toContainText('Imported 1 saved locator');
  await expect(extensionPage.locator('#di-saved')).toContainText('#link');

  await extensionPage.locator('#di-saved-import-file').setInputFiles({
    name: 'saved.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv)
  });
  await expect(extensionPage.locator('#di-toast')).toContainText('No new saved locators to import');
  expect(await extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  )).toBe(2);
});

test('panel exports saved locators as CSV and imports them back', async () => {
  const entry = {
    id: 'csv-round-trip',
    key: 'css::#save',
    name: 'Save, "main"',
    scope: 'CSS',
    type: 'css',
    value: '#save',
    testType: 'css',
    testValue: '#save',
    count: 1,
    url: 'https://example.test/a,b',
    savedAt: 1700000000000
  };
  await extensionPage.evaluate((rows) => chrome.storage.local.set({ 'di:panel:saved': rows }), [entry]);
  await extensionPage.reload();
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 10000 }).toBe(1);

  const downloadPromise = extensionPage.waitForEvent('download');
  await extensionPage.evaluate(() => document.getElementById('di-saved-csv').click());
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^dom-inspector-saved-.*\.csv$/);
  const csvText = fs.readFileSync(await download.path(), 'utf8');
  const [header, row] = csvText.trim().split(/\r?\n/);
  expect(header).toBe('name,scope,type,value,testType,testValue,count,url,savedAt');
  expect(row).toContain('"Save, ""main"""');
  expect(row).toContain('"#save"');
  expect(row).toContain('"https://example.test/a,b"');

  const jsonPromise = extensionPage.waitForEvent('download');
  await extensionPage.evaluate(() => document.getElementById('di-saved-json').click());
  const jsonDownload = await jsonPromise;
  expect(jsonDownload.suggestedFilename()).toMatch(/^dom-inspector-saved-.*\.json$/);
  const exported = JSON.parse(fs.readFileSync(await jsonDownload.path(), 'utf8'));
  expect(exported).toMatchObject({ extension: 'DOM Inspector' });
  expect(exported.saved.length).toBe(1);
  expect(exported.saved[0]).toMatchObject({
    name: 'Save, "main"', type: 'css', value: '#save', count: 1,
    url: 'https://example.test/a,b', savedAt: 1700000000000
  });

  await extensionPage.evaluate(() => chrome.storage.local.remove('di:panel:saved'));
  await extensionPage.reload();
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 10000 }).toBe(0);

  await extensionPage.locator('#di-saved-import-file').setInputFiles({
    name: 'round-trip.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csvText)
  });
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 10000 }).toBe(1);
  await expect(extensionPage.locator('#di-toast')).toContainText('Imported 1 saved locator');
  const stored = await extensionPage.evaluate(async () => {
    const data = await chrome.storage.local.get('di:panel:saved');
    return data['di:panel:saved'];
  });
  expect(stored[0]).toMatchObject({ name: 'Save, "main"', type: 'css', value: '#save', count: 1 });
  await extensionPage.evaluate(() => chrome.storage.local.remove('di:panel:saved'));
});

test('panel saved CSV export neutralises formula cells', async () => {
  const entry = {
    id: 'csv-formula', key: 'css::#save', name: '=HYPERLINK("http://example.test")',
    scope: 'CSS', type: 'css', value: '#save', testType: 'css', testValue: '#save',
    count: 1, url: '+cmd', savedAt: 1700000000000
  };
  await extensionPage.evaluate((rows) => chrome.storage.local.set({ 'di:panel:saved': rows }), [entry]);
  await extensionPage.reload();
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 10000 }).toBe(1);

  const downloadPromise = extensionPage.waitForEvent('download');
  await extensionPage.evaluate(() => document.getElementById('di-saved-csv').click());
  const download = await downloadPromise;
  const csvText = fs.readFileSync(await download.path(), 'utf8');
  await extensionPage.evaluate(() => chrome.storage.local.remove('di:panel:saved'));

  expect(csvText).not.toContain('"=HYPERLINK');
  expect(csvText).toContain("'=HYPERLINK");
  expect(csvText).not.toContain('"+cmd');

  await extensionPage.evaluate(() => chrome.storage.local.remove('di:panel:saved'));
  await extensionPage.reload();
  await extensionPage.locator('#di-saved-import-file').setInputFiles({
    name: 'formula.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csvText)
  });
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 10000 }).toBe(1);
  const restored = await extensionPage.evaluate(async () => {
    const data = await chrome.storage.local.get('di:panel:saved');
    const saved = data['di:panel:saved'][0];
    return { name: saved.name, url: saved.url, value: saved.value };
  });
  expect(restored).toEqual({
    name: '=HYPERLINK("http://example.test")',
    url: '+cmd',
    value: '#save'
  });
  await extensionPage.evaluate(() => chrome.storage.local.remove('di:panel:saved'));
});

test('panel expands a collapsed tester when editing a saved locator', async () => {
  const entry = {
    id: 'edit-saved', key: 'css::#save', name: 'Edit target', scope: 'CSS', type: 'css',
    value: '#save', testType: 'css', testValue: '#save', count: 1
  };
  await extensionPage.evaluate((rows) => chrome.storage.local.set({ 'di:panel:saved': rows }), [entry]);
  await extensionPage.reload();
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 10000 }).toBe(1);

  const toggle = extensionPage.locator('#di-tester-card .section-toggle');
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');

  await extensionPage.evaluate(() => {
    document.querySelector('#di-saved .saved-row button[title="Edit in tester"]').click();
  });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(extensionPage.locator('#di-tester-body')).toBeVisible();
  await expect(extensionPage.locator('#di-input')).toHaveValue('#save');
  await extensionPage.evaluate(() => chrome.storage.local.remove('di:panel:saved'));
});

test('panel caps a single saved import at 500 entries', async () => {
  await extensionPage.evaluate(() => chrome.storage.local.remove('di:panel:saved'));
  await extensionPage.reload();
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 10000 }).toBe(0);

  const entries = Array.from({ length: 510 }, (_, index) => ({
    key: `css::#bulk-${index}`, type: 'css', value: `#bulk-${index}`, name: `Bulk ${index}`
  }));
  await extensionPage.locator('#di-saved-import-file').setInputFiles({
    name: 'bulk.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ saved: entries }))
  });
  await expect(extensionPage.locator('#di-toast')).toContainText('Imported 500 saved locators');
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 10000 }).toBe(500);
  await extensionPage.evaluate(() => chrome.storage.local.remove('di:panel:saved'));
});

test('panel drops malformed saved entries on load', async () => {
  const rows = [
    null,
    {},
    { id: 'no-value', type: 'css' },
    { id: 'empty-value', type: 'css', value: '   ' },
    { id: 'valid-one', key: 'css::#save', type: 'css', value: '#save', name: 'Valid' },
    { id: 'valid-dup', key: 'css::#save', type: 'css', value: '#save', name: 'Duplicate key' }
  ];
  await extensionPage.evaluate((entries) => chrome.storage.local.set({ 'di:panel:saved': entries }), rows);
  await extensionPage.reload();
  await expect.poll(() => extensionPage.evaluate(() => ({
    rows: document.querySelectorAll('#di-saved .saved-row').length,
    name: document.querySelector('#di-saved .saved-name')?.value
  })), { timeout: 3000 }).toEqual({ rows: 1, name: 'Valid' });
  await extensionPage.evaluate(() => chrome.storage.local.remove('di:panel:saved'));
});

test('panel normalises duplicate saved locator ids', async () => {
  const entries = [
    { id: 'same-id', key: 'css::#save', name: 'First', type: 'css', value: '#save', savedAt: 3 },
    { id: 'same-id', key: 'css::#link', name: 'Second', type: 'css', value: '#link', savedAt: 2 },
    { id: 'same-id', key: 'css::#email', name: 'Third', type: 'css', value: '#email', savedAt: 1 }
  ];
  await extensionPage.evaluate((rows) => chrome.storage.local.set({ 'di:panel:saved': rows }), entries);
  await extensionPage.reload();
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 10000 }).toBe(3);

  await extensionPage.evaluate(() => {
    document.querySelector('#di-saved .saved-row button[title="Move down"]').click();
  });
  const ids = await extensionPage.evaluate(async () => {
    const data = await chrome.storage.local.get('di:panel:saved');
    return (data['di:panel:saved'] || []).map((entry) => entry.id);
  });
  expect(ids.length).toBe(3);
  expect(new Set(ids).size).toBe(3);
  await extensionPage.evaluate(() => chrome.storage.local.remove('di:panel:saved'));
});

test('panel discards expired requests and leaves another tab’s request alone', async () => {
  await fixturePage.bringToFront();
  await extensionPage.reload();
  await expect(extensionPage.locator('#di-status')).not.toContainText('Open a page, then pick');
  const key = `di:panel:focus:${fixtureTabId}`;
  const other = 'di:panel:focus:99999999';
  await extensionPage.evaluate(async ({ key, other }) => {
    document.getElementById('di-input').value = 'unchanged';
    await chrome.storage.session.set({
      [key]: { target: 'tester', at: Date.now() - 61000 },
      [other]: { target: 'tester', at: Date.now() }
    });
  }, { key, other });
  await expect.poll(() => extensionPage.evaluate(async key =>
    Object.keys(await chrome.storage.session.get(key)), key)).toEqual([]);
  await expect(extensionPage.locator('#di-input')).toHaveValue('unchanged');
  expect(await extensionPage.evaluate(async key => (await chrome.storage.session.get(key))[key]?.target, other)).toBe('tester');
  await extensionPage.evaluate(key => chrome.storage.session.remove(key), other);
});

test('a second focus write waits for the first request to be consumed', async () => {
  await fixturePage.bringToFront();
  await extensionPage.reload();
  await expect(extensionPage.locator('#di-status')).not.toContainText('Open a page, then pick');
  const key = `di:panel:focus:${fixtureTabId}`;
  await extensionPage.evaluate(async key => {
    const session = chrome.storage.session;
    const remove = session.remove.bind(session);
    window.focusClaims = [];
    session.remove = async name => {
      if (name === key) {
        const blocked = await navigator.locks.request(key, { ifAvailable: true }, lock => !lock);
        window.focusClaims.push(blocked);
        if (window.focusClaims.length === 1) {
          // Queue the next writer precisely between the panel's get and remove.
          // Awaiting it here would deadlock the first exclusive claim.
          window.focusWriter = navigator.locks.request(key, () =>
            session.set({ [key]: { target: 'heal', at: Date.now() } }));
        }
      }
      return remove(name);
    };
    await session.set({ [key]: { target: 'tester', at: Date.now() - 61000 } });
  }, key);
  try {
    await expect.poll(() => extensionPage.evaluate(() => window.focusClaims)).toEqual([true, true]);
    await extensionPage.evaluate(() => window.focusWriter);
    await expect.poll(() => extensionPage.evaluate(() => document.activeElement.id)).toBe('di-heal-input');
    expect(await extensionPage.evaluate(key => chrome.storage.session.get(key), key)).toEqual({});
  } finally {
    await extensionPage.reload();
    await expect(extensionPage.locator('#di-status')).not.toContainText('Open a page, then pick');
  }
});

test('switching A to B to A clears the tester fields each time', async () => {
  const otherPage = await context.newPage();
  try {
    await otherPage.goto(baseURL + '?tab=other');
    await fixturePage.bringToFront();
    await extensionPage.reload();
    await expect(extensionPage.locator('#di-status')).not.toContainText('Open a page, then pick');
    const setFields = () => extensionPage.evaluate(() => {
      document.getElementById('di-input').value = '#private';
      document.getElementById('di-type').value = 'xpath';
      document.getElementById('di-type-text').value = 'private text';
    });
    const expectCleared = async () => {
      await expect(extensionPage.locator('#di-input')).toHaveValue('');
      await expect(extensionPage.locator('#di-type')).toHaveValue('auto');
      await expect(extensionPage.locator('#di-type-text')).toHaveValue('');
    };
    await setFields();
    await otherPage.bringToFront();
    await expectCleared();
    await setFields();
    await fixturePage.bringToFront();
    await expectCleared();
    await setFields();
    await fixturePage.reload();
    await expectCleared();
  } finally {
    await otherPage.close();
    await fixturePage.bringToFront();
  }
});

test('returning to A consumes its pending focus request and restores its locator', async () => {
  const otherPage = await context.newPage();
  const key = `di:panel:focus:${fixtureTabId}`;
  try {
    await otherPage.goto(baseURL + '?tab=other-focus');
    await fixturePage.bringToFront();
    await extensionPage.reload();
    await expect(extensionPage.locator('#di-status')).not.toContainText('Open a page, then pick');
    await startPicking();
    await clickElement(fixturePage.locator('#save'));
    await expect(extensionPage.locator('#di-status')).toContainText('button#save captured');
    await expect.poll(async () => (await fixtureLastPayload())?.css?.best?.selector).toBe('#save');
    await extensionPage.evaluate(() => {
      document.getElementById('di-input').value = '#from-a';
      document.getElementById('di-type-text').value = 'from A';
    });
    await otherPage.bringToFront();
    await expect(extensionPage.locator('#di-input')).toHaveValue('');
    await extensionPage.evaluate(() => {
      document.getElementById('di-input').value = '#from-b';
      document.getElementById('di-type').value = 'xpath';
      document.getElementById('di-type-text').value = 'from B';
    });
    await extensionPage.evaluate(key => chrome.storage.session.set({
      [key]: { target: 'tester', at: Date.now() }
    }), key);
    expect((await extensionPage.evaluate(key => chrome.storage.session.get(key), key))[key]?.target).toBe('tester');
    await expect(extensionPage.locator('#di-input')).toHaveValue('#from-b');
    await fixturePage.bringToFront();
    await expect(extensionPage.locator('#di-input')).toHaveValue('#save');
    await expect(extensionPage.locator('#di-type')).toHaveValue('css');
    await expect(extensionPage.locator('#di-type-text')).toHaveValue('');
    await expect.poll(() => extensionPage.evaluate(key => chrome.storage.session.get(key), key)).toEqual({});
  } finally {
    await extensionPage.evaluate(key => chrome.storage.session.remove(key), key);
    await otherPage.close();
    await fixturePage.bringToFront();
  }
});

test('a tab switch during a focus lookup leaves the request for its original tab', async () => {
  const otherPage = await context.newPage();
  const key = `di:panel:focus:${fixtureTabId}`;
  try {
    await otherPage.goto(baseURL + '?tab=lookup');
    await fixturePage.bringToFront();
    await extensionPage.reload();
    await expect(extensionPage.locator('#di-status')).not.toContainText('Open a page, then pick');
    await startPicking();
    await clickElement(fixturePage.locator('#save'));
    await expect(extensionPage.locator('#di-status')).toContainText('button#save captured');
    await expect.poll(async () => (await fixtureLastPayload())?.css?.best?.selector).toBe('#save');
    await extensionPage.evaluate(async ({ key, tabId }) => {
      const original = chrome.runtime.sendMessage.bind(chrome.runtime);
      const gate = new Promise(resolve => { window.releaseFocus = resolve; });
      chrome.runtime.sendMessage = async message => {
        if (message.type !== 'DI_GET_LAST' || message.tabId !== tabId) return original(message);
        chrome.runtime.sendMessage = original;
        const result = await original(message);
        window.focusWaiting = true;
        await gate;
        return result;
      };
      document.getElementById('di-input').value = '#before-switch';
      await chrome.storage.session.set({ [key]: { target: 'tester', at: Date.now() } });
    }, { key, tabId: fixtureTabId });
    await expect.poll(() => extensionPage.evaluate(() => window.focusWaiting)).toBe(true);
    await otherPage.bringToFront();
    await expect(extensionPage.locator('#di-input')).toHaveValue('');
    const pending = await extensionPage.evaluate(async key => {
      window.releaseFocus();
      return navigator.locks.request(key, async () => (await chrome.storage.session.get(key))[key]);
    }, key);
    expect(pending?.target).toBe('tester');
    await expect(extensionPage.locator('#di-input')).toHaveValue('');
    await fixturePage.bringToFront();
    await expect(extensionPage.locator('#di-input')).toHaveValue('#save');
    await expect.poll(() => extensionPage.evaluate(key => chrome.storage.session.get(key), key)).toEqual({});
  } finally {
    await extensionPage.evaluate(async key => {
      window.releaseFocus?.();
      await chrome.storage.session.remove(key);
    }, key);
    await otherPage.close();
    await fixturePage.bringToFront();
    await extensionPage.reload();
    await expect(extensionPage.locator('#di-status')).not.toContainText('Open a page, then pick');
  }
});

test('panel applies a focus request to the tester', async () => {
  const toggle = extensionPage.locator('#di-tester-card .section-toggle');
  if ((await toggle.getAttribute('aria-expanded')) === 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');

  await startPicking();
  await clickElement(fixturePage.locator('#save'));
  await expect.poll(async () => (await fixtureLastPayload())?.element?.id).toBe('save');
  await extensionPage.evaluate((tabId) => chrome.storage.session.set({
    [`di:panel:focus:${tabId}`]: { target: 'tester', at: Date.now() }
  }), fixtureTabId);
  await expect(toggle).toHaveAttribute('aria-expanded', 'true', { timeout: 5000 });
  await expect(extensionPage.locator('#di-input')).toHaveValue('#save');
  await expect.poll(() => extensionPage.evaluate(async (tabId) => {
    const key = `di:panel:focus:${tabId}`;
    const data = await chrome.storage.session.get(key);
    return data[key];
  }, fixtureTabId), { timeout: 5000 }).toBeUndefined();
  await extensionPage.evaluate(() => {
    const input = document.getElementById('di-input');
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
});

test('panel reorders saved locators with up/down controls', async () => {
  const entries = [
    { id: 'order-a', key: 'css::#save', name: 'First save', scope: 'CSS', type: 'css', value: '#save', savedAt: 2 },
    { id: 'order-b', key: 'css::#link', name: 'Second link', scope: 'CSS', type: 'css', value: '#link', savedAt: 1 }
  ];
  await extensionPage.evaluate((value) => chrome.storage.local.set({ 'di:panel:saved': value }), entries);
  await extensionPage.reload();
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 10000 }).toBe(2);

  const initial = await extensionPage.evaluate(() => {
    const rows = [...document.querySelectorAll('#di-saved .saved-row')];
    return {
      rows: rows.length,
      upDisabled: rows.map((row) => row.querySelector('button[title="Move up"]').disabled),
      downDisabled: rows.map((row) => row.querySelector('button[title="Move down"]').disabled)
    };
  });
  expect(initial.upDisabled).toEqual([true, false]);
  expect(initial.downDisabled).toEqual([false, true]);

  await extensionPage.evaluate(() => {
    const first = document.querySelector('#di-saved .saved-row');
    first.querySelector('button[title="Move down"]').click();
  });
  await expect.poll(async () => extensionPage.evaluate(async () => {
    const data = await chrome.storage.local.get('di:panel:saved');
    return (data['di:panel:saved'] || []).map((entry) => entry.id);
  }), { timeout: 5000 }).toEqual(['order-b', 'order-a']);

  await extensionPage.evaluate(() => {
    const rows = [...document.querySelectorAll('#di-saved .saved-row')];
    rows[1].querySelector('button[title="Move up"]').click();
  });
  await expect.poll(async () => extensionPage.evaluate(async () => {
    const data = await chrome.storage.local.get('di:panel:saved');
    return (data['di:panel:saved'] || []).map((entry) => entry.id);
  }), { timeout: 5000 }).toEqual(['order-a', 'order-b']);
});

test('panel filters saved locators and hides the filter when empty', async () => {
  const entries = [
    { id: 'filter-a', key: 'css::#save', name: 'First save', scope: 'CSS', type: 'css', value: '#save', savedAt: 2 },
    { id: 'filter-b', key: 'css::#link', name: 'Second link', scope: 'CSS', type: 'css', value: '#link', url: 'https://example.test/docs', savedAt: 1 }
  ];
  await extensionPage.evaluate((value) => chrome.storage.local.set({ 'di:panel:saved': value }), entries);
  await extensionPage.reload();
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 10000 }).toBe(2);
  await expect.poll(() => extensionPage.evaluate(() =>
    document.getElementById('di-saved-filter').hidden
  ), { timeout: 5000 }).toBe(false);

  await extensionPage.evaluate(() => {
    const filter = document.getElementById('di-saved-filter');
    filter.value = 'link';
    filter.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 5000 }).toBe(1);
  await expect(extensionPage.locator('#di-saved')).toContainText('#link');
  await expect(extensionPage.locator('#di-saved')).toContainText('https://example.test/docs');
  await expect(extensionPage.locator('#di-saved')).not.toContainText('#save');

  await extensionPage.locator('#di-saved-filter').press('Escape');
  await expect(extensionPage.locator('#di-saved-filter')).toHaveValue('');
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 5000 }).toBe(2);

  await extensionPage.evaluate(() => {
    const filter = document.getElementById('di-saved-filter');
    filter.value = 'example.test/docs';
    filter.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 5000 }).toBe(1);
  await expect(extensionPage.locator('#di-saved')).toContainText('#link');
  await extensionPage.locator('#di-saved-filter').press('Escape');

  await extensionPage.evaluate(() => {
    const filter = document.getElementById('di-saved-filter');
    filter.value = 'no-such-saved';
    filter.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 5000 }).toBe(0);
  await expect(extensionPage.locator('#di-saved')).toContainText('No saved locators match the filter.');

  await extensionPage.evaluate(() => {
    const filter = document.getElementById('di-saved-filter');
    filter.value = '';
    filter.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 5000 }).toBe(2);

  await extensionPage.evaluate(() => chrome.storage.local.remove('di:panel:saved'));
  await extensionPage.reload();
  await expect.poll(() => extensionPage.evaluate(() =>
    document.getElementById('di-saved-filter').hidden
  ), { timeout: 10000 }).toBe(true);
  const tools = await extensionPage.evaluate(() => ({
    check: document.getElementById('di-saved-check').disabled,
    pom: document.getElementById('di-saved-pom').disabled,
    json: document.getElementById('di-saved-json').disabled,
    csv: document.getElementById('di-saved-csv').disabled,
    clear: document.getElementById('di-saved-clear').disabled,
    importEnabled: !document.getElementById('di-saved-import').disabled
  }));
  expect(tools).toEqual({ check: true, pom: true, json: true, csv: true, clear: true, importEnabled: true });
});

test('panel shows saved Playwright rows in the selected language', async () => {
  const entry = {
    id: 'lang-saved', key: 'playwright::save-btn', name: 'Language saved', type: 'playwright',
    value: "page.getByTestId('save-btn')", testType: 'playwright',
    testValue: "page.getByTestId('save-btn')", count: 1
  };
  await extensionPage.evaluate((rows) => chrome.storage.local.set({ 'di:panel:saved': rows }), [entry]);
  await extensionPage.reload();
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 10000 }).toBe(1);

  await extensionPage.evaluate(() => {
    const lang = document.getElementById('di-lang');
    lang.value = 'python';
    lang.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(extensionPage.locator('#di-saved')).toContainText('get_by_test_id("save-btn")');

  await extensionPage.evaluate(() => {
    const filter = document.getElementById('di-saved-filter');
    filter.value = 'get_by_test_id';
    filter.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 5000 }).toBe(1);
  await extensionPage.locator('#di-saved-filter').press('Escape');
  await extensionPage.evaluate(() => document.getElementById('di-reset').click());
  await extensionPage.evaluate(() => chrome.storage.local.remove('di:panel:saved'));
});

test('panel re-checks saved locators and records counts and errors', async () => {
  await fixturePage.goto(baseURL);
  await fixturePage.waitForLoadState('domcontentloaded');
  await fixturePage.bringToFront();
  await waitFor(async () => {
    const response = await sendToFixture({ type: 'DI_PING' }, { frameId: 0 });
    return response && response.ok ? response : null;
  }, 10000);

  const entries = [
    { id: 'check-a', key: 'css::#save', name: 'Valid save', type: 'css', value: '#save', testType: 'css', testValue: '#save', count: null },
    { id: 'check-b', key: 'css::#missing', name: 'Broken save', type: 'css', value: '#missing', testType: 'css', testValue: '#missing', count: null },
    { id: 'check-c', key: 'css::.rowbtn', name: 'Duplicate rows', type: 'css', value: '.rowbtn', testType: 'css', testValue: '.rowbtn', count: null },
    { id: 'check-d', key: 'testrigor::Save', name: 'TestRigor snippet', type: 'testrigor', value: 'Save', count: null },
    { id: 'check-e', key: 'css::#link', name: 'From another page', type: 'css', value: '#link', testType: 'css', testValue: '#link', url: 'https://other.example/page', count: null }
  ];
  await extensionPage.evaluate((value) => chrome.storage.local.set({ 'di:panel:saved': value }), entries);
  await extensionPage.reload();
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 10000 }).toBe(5);

  await extensionPage.evaluate(() => document.getElementById('di-saved-check').click());
  await expect.poll(() => extensionPage.evaluate(() =>
    document.getElementById('di-status').textContent
  ), { timeout: 10000 }).toContain('Checked 3 of 5 saved locators');
  await expect(extensionPage.locator('#di-status')).toContainText('1 unique');
  await expect(extensionPage.locator('#di-status')).toContainText('1 not unique');
  await expect(extensionPage.locator('#di-status')).toContainText('1 broken');
  await expect(extensionPage.locator('#di-status')).toContainText('1 not testable');
  await expect(extensionPage.locator('#di-status')).toContainText('1 other page');
  await expect(extensionPage.locator('#di-saved')).toContainText('No elements matched');

  const stored = await extensionPage.evaluate(async () => {
    const data = await chrome.storage.local.get('di:panel:saved');
    return data['di:panel:saved'];
  });
  const byId = Object.fromEntries(stored.map((entry) => [entry.id, entry]));
  expect(byId['check-a'].count).toBe(1);
  expect(byId['check-a'].error).toBe('');
  expect(byId['check-b'].count).toBe(0);
  expect(byId['check-b'].error).toMatch(/no elements matched/i);
  expect(byId['check-c'].count).toBe(2);
  expect(byId['check-c'].error).toBe('');
  expect(byId['check-d'].count).toBeNull();
  expect(byId['check-d'].error).toBe('');
  expect(byId['check-e'].count).toBeNull();
  expect(byId['check-e'].error).toBe('');
});

test('panel disables Reset while a saved re-check runs', async () => {
  await fixturePage.bringToFront();
  await waitFor(async () => {
    const response = await sendToFixture({ type: 'DI_PING' }, { frameId: 0 });
    return response && response.ok ? response : null;
  }, 10000);
  const entry = {
    id: 'busy-check', key: 'css::#save', name: 'Busy check', type: 'css', value: '#save',
    testType: 'css', testValue: '#save', count: null
  };
  await extensionPage.evaluate((rows) => chrome.storage.local.set({ 'di:panel:saved': rows }), [entry]);
  await extensionPage.reload();
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 10000 }).toBe(1);

  await extensionPage.evaluate(() => {
    window.__diSendMessage = chrome.tabs.sendMessage.bind(chrome.tabs);
    chrome.tabs.sendMessage = (...args) => new Promise((resolve, reject) => {
      setTimeout(() => window.__diSendMessage(...args).then(resolve, reject), 400);
    });
  });
  try {
    await extensionPage.evaluate(() => document.getElementById('di-saved-check').click());
    await expect.poll(() => extensionPage.evaluate(() => document.getElementById('di-reset').disabled), { timeout: 3000 }).toBe(true);
    await expect(extensionPage.locator('#di-saved-check')).toBeDisabled();
    await expect.poll(() => extensionPage.evaluate(() => document.getElementById('di-reset').disabled), { timeout: 10000 }).toBe(false);
  } finally {
    await extensionPage.evaluate(() => {
      if (window.__diSendMessage) chrome.tabs.sendMessage = window.__diSendMessage;
      delete window.__diSendMessage;
      chrome.storage.local.remove('di:panel:saved');
    });
  }
});

test('panel fixes a broken saved locator in place', async () => {
  await fixturePage.goto(baseURL);
  await fixturePage.waitForLoadState('domcontentloaded');
  await fixturePage.bringToFront();
  await waitFor(async () => {
    const response = await sendToFixture({ type: 'DI_PING' }, { frameId: 0 });
    return response && response.ok ? response : null;
  }, 10000);

  const entry = {
    id: 'fix-saved', key: 'css::#sav', name: 'Broken save', scope: 'CSS', type: 'css',
    value: '#sav', testType: 'css', testValue: '#sav', count: 0, error: 'No elements matched'
  };
  await extensionPage.evaluate((rows) => chrome.storage.local.set({ 'di:panel:saved': rows }), [entry]);
  await extensionPage.reload();
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 10000 }).toBe(1);

  await extensionPage.evaluate(() => {
    document.querySelector('#di-saved .saved-row button[title="Fix saved locator with the repair engine"]').click();
  });
  await expect(extensionPage.locator('#di-toast')).toContainText('Saved locator fixed');
  await expect.poll(async () => extensionPage.evaluate(async () => {
    const data = await chrome.storage.local.get('di:panel:saved');
    const saved = (data['di:panel:saved'] || [])[0];
    return saved && { value: saved.value, testValue: saved.testValue, count: saved.count, error: saved.error };
  }), { timeout: 10000 }).toEqual({ value: '#save', testValue: '#save', count: 1, error: '' });
  await expect(extensionPage.locator('#di-saved')).toContainText('#save');
  await extensionPage.evaluate(() => chrome.storage.local.remove('di:panel:saved'));
});

test('panel refuses to fix a saved locator from another page', async () => {
  const entry = {
    id: 'fix-other-page', key: 'css::#sav', name: 'Other page save', scope: 'CSS', type: 'css',
    value: '#sav', testType: 'css', testValue: '#sav', url: 'https://other.example/page', count: 0,
    error: 'No elements matched'
  };
  await extensionPage.evaluate((rows) => chrome.storage.local.set({ 'di:panel:saved': rows }), [entry]);
  await extensionPage.reload();
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 10000 }).toBe(1);

  await extensionPage.locator('#di-saved .saved-row button[title="Test & highlight"]').click();
  await expect(extensionPage.locator('#di-toast')).toContainText('belongs to another page');
  await extensionPage.locator('#di-saved .saved-row button[title="Fix saved locator with the repair engine"]').click();
  await expect(extensionPage.locator('#di-toast')).toContainText('belongs to another page');
  const stored = await extensionPage.evaluate(async () => {
    const data = await chrome.storage.local.get('di:panel:saved');
    return data['di:panel:saved'][0];
  });
  expect(stored).toMatchObject({ value: '#sav', testValue: '#sav', url: 'https://other.example/page' });
  await extensionPage.evaluate(() => chrome.storage.local.remove('di:panel:saved'));
});

test('panel saves and removes a locator with the star action', async () => {
  await extensionPage.evaluate(() => chrome.storage.local.remove('di:panel:saved'));
  await extensionPage.reload();
  await fixturePage.bringToFront();
  await startPicking();
  await clickElement(fixturePage.locator('#save'));
  await waitFor(async () => {
    const value = await fixtureLastPayload();
    return value && value.element.id === 'save';
  }, 10000);
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-css button[data-save-key]').length
  ), { timeout: 10000 }).toBeGreaterThan(0);

  await extensionPage.evaluate(() => {
    document.querySelector('#di-css button[data-save-key="css::#save"]').click();
  });
  await expect.poll(async () => extensionPage.evaluate(async () => {
    const data = await chrome.storage.local.get('di:panel:saved');
    return (data['di:panel:saved'] || []).length;
  }), { timeout: 5000 }).toBe(1);
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-saved .saved-row').length
  ), { timeout: 5000 }).toBe(1);
  expect(await extensionPage.evaluate(() =>
    document.querySelector('#di-css button[data-save-key="css::#save"]').getAttribute('aria-pressed')
  )).toBe('true');

  await extensionPage.evaluate(() => {
    document.querySelector('#di-css button[data-save-key="css::#save"]').click();
  });
  await expect.poll(async () => extensionPage.evaluate(async () => {
    const data = await chrome.storage.local.get('di:panel:saved');
    return (data['di:panel:saved'] || []).length;
  }), { timeout: 5000 }).toBe(0);
  expect(await extensionPage.evaluate(() =>
    document.querySelector('#di-css button[data-save-key="css::#save"]').getAttribute('aria-pressed')
  )).toBe('false');
});

test('saving a locator confirms a URL containing query and fragment', async () => {
  await extensionPage.evaluate(() => chrome.storage.local.remove('di:panel:saved'));
  await extensionPage.reload();
  const sensitiveURL = baseURL + '?token=private-value#fragment';
  await fixturePage.goto(sensitiveURL);
  await startPicking();
  await clickElement(fixturePage.locator('#save'));
  await expect.poll(async () => (await fixtureLastPayload())?.url).toBe(sensitiveURL);
  // The worker may have cached this pick while the panel still shows the
  // previous page's identical #save star. Wait for the rendered URL itself.
  await expect(extensionPage.locator('#di-info dd').filter({ hasText: 'token=private-value' })).toHaveText(sensitiveURL);
  const star = extensionPage.locator('#di-css button[data-save-key="css::#save"]');
  await expect(star).toBeVisible();
  // The panel is a background tab in this harness. Chrome can suppress
  // native dialogs there, so exercise the prompt contract explicitly.
  const respond = answer => star.evaluate((button, accepted) => {
    const original = window.confirm;
    let prompt;
    window.confirm = message => { prompt = message; return accepted; };
    try { button.click(); } finally { window.confirm = original; }
    return prompt;
  }, answer);
  expect(await respond(false)).toContain('full page URL');
  expect((await extensionPage.evaluate(() => chrome.storage.local.get('di:panel:saved')))['di:panel:saved'] || []).toEqual([]);
  expect(await respond(true)).toContain('full page URL');
  await expect.poll(async () => (await extensionPage.evaluate(() => chrome.storage.local.get('di:panel:saved')))['di:panel:saved']?.[0]?.url).toBe(sensitiveURL);
  await extensionPage.evaluate(() => chrome.storage.local.remove('di:panel:saved'));
  await fixturePage.goto(baseURL);
});

test('panel locks the healing input while checking', async () => {
  await fixturePage.bringToFront();
  await waitFor(async () => {
    const response = await sendToFixture({ type: 'DI_PING' }, { frameId: 0 });
    return response && response.ok ? response : null;
  }, 10000);

  await extensionPage.evaluate(() => {
    window.__diSendMessage = chrome.tabs.sendMessage.bind(chrome.tabs);
    chrome.tabs.sendMessage = (...args) => new Promise((resolve, reject) => {
      setTimeout(() => window.__diSendMessage(...args).then(resolve, reject), 400);
    });
    const input = document.getElementById('di-heal-input');
    input.value = '#save';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('di-heal-check').click();
  });
  try {
    await expect.poll(() => extensionPage.evaluate(() => document.getElementById('di-heal-input').disabled), { timeout: 3000 }).toBe(true);
    await expect.poll(() => extensionPage.evaluate(() =>
      [...document.querySelectorAll('#di-heal-results .heal-row')].every((row) => !/status-(pending|checking)/.test(row.className))
    ), { timeout: 10000 }).toBe(true);
    await expect.poll(() => extensionPage.evaluate(() => document.getElementById('di-heal-input').disabled), { timeout: 3000 }).toBe(false);
  } finally {
    await extensionPage.evaluate(() => {
      if (window.__diSendMessage) chrome.tabs.sendMessage = window.__diSendMessage;
      delete window.__diSendMessage;
      document.getElementById('di-heal-clear').click();
    });
  }
});

test('panel batch healing flags a broken selector and verifies its fix', async () => {
  await startHealingExample();

  const checked = await extensionPage.evaluate(() => [...document.querySelectorAll('#di-heal-results .heal-row')].map((row) => ({
    className: row.className,
    text: row.textContent
  })));
  expect(checked.some((row) => row.className.includes('status-broken'))).toBe(true);
  expect(checked.some((row) => row.className.includes('status-ok'))).toBe(true);

  await applyHealingFix();

  const healed = await extensionPage.evaluate(() => ({
    fixed: [...document.querySelectorAll('#di-heal-results .heal-row.status-fixed')].length,
    fixes: [...document.querySelectorAll('#di-heal-results .heal-fix code')].map((node) => node.textContent),
    meta: document.getElementById('di-heal-meta').textContent
  }));
  expect(healed.fixed).toBe(1);
  expect(healed.fixes).toContain('#save');
  expect(healed.meta).toContain('fixed');
});

test('panel healing exports a JSON report and clears the rows', async () => {
  await startHealingExample();
  await applyHealingFix();

  const downloadPromise = extensionPage.waitForEvent('download');
  await extensionPage.evaluate(() => document.getElementById('di-heal-json').click());
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^dom-inspector-healing-.*\.json$/);
  const file = await download.path();
  expect(file).toBeTruthy();
  const report = JSON.parse(fs.readFileSync(file, 'utf8'));
  expect(report.extension).toBe('DOM Inspector');
  expect(Array.isArray(report.results)).toBe(true);
  expect(report.results.length).toBe(2);
  expect(report.results.some((row) => row.fixed === '#save' && row.status === 'fixed')).toBe(true);

  const csvDownloadPromise = extensionPage.waitForEvent('download');
  await extensionPage.evaluate(() => document.getElementById('di-heal-csv').click());
  const csvDownload = await csvDownloadPromise;
  expect(csvDownload.suggestedFilename()).toMatch(/^dom-inspector-healing-.*\.csv$/);
  const csvText = fs.readFileSync(await csvDownload.path(), 'utf8');
  const csvRows = csvText.trim().split(/\r?\n/);
  expect(csvRows[0]).toBe('index,original,status,count,type,error,fixed,fixedType,score,elementTag,elementId,review,suggestion');
  expect(csvRows.length).toBe(3);
  expect(csvText).toContain('"fixed"');
  expect(csvText).toContain('"#save"');

  await extensionPage.evaluate(() => document.getElementById('di-heal-copy').click());
  await expect(extensionPage.locator('#di-toast')).toContainText('Copied healing report');

  await extensionPage.evaluate(() => document.getElementById('di-heal-clear').click());
  await expect.poll(() => extensionPage.evaluate(() =>
    document.querySelectorAll('#di-heal-results .heal-row').length
  ), { timeout: 5000 }).toBe(0);
  await expect(extensionPage.locator('#di-heal-empty')).toBeVisible();
  await expect(extensionPage.locator('#di-status')).toContainText('Healing results cleared.');
});

test('panel persists language and picking toggles across reload', async () => {
  await extensionPage.evaluate(() => {
    const set = (id, value, event) => {
      const node = document.getElementById(id);
      if (node.type === 'checkbox') node.checked = value;
      else node.value = value;
      node.dispatchEvent(new Event(event, { bubbles: true }));
    };
    set('di-lang', 'csharp', 'change');
    set('di-await', true, 'change');
    set('di-unique', true, 'change');
    set('di-continuous', true, 'change');
  });
  const expected = { lang: 'csharp', await: true, unique: true, continuous: true };
  // Storage writes are debounced and reload completes before async panel init.
  // Check both boundaries independently.
  await expect.poll(() => extensionPage.evaluate(async () =>
    (await chrome.storage.local.get('di:panel:settings'))['di:panel:settings']
  )).toMatchObject(expected);
  await extensionPage.reload();
  await expect.poll(() => extensionPage.evaluate(() => ({
    lang: document.getElementById('di-lang').value,
    await: document.getElementById('di-await').checked,
    unique: document.getElementById('di-unique').checked,
    continuous: document.getElementById('di-continuous').checked
  }))).toEqual(expected);
  await extensionPage.evaluate(() => document.getElementById('di-reset').click());
  await expect(extensionPage.locator('#di-reset')).toBeEnabled();
  await expect(extensionPage.locator('#di-lang')).toHaveValue('js');
});

test('panel Reset restores defaults and clears filters', async () => {
  await extensionPage.evaluate(() => {
    const lang = document.getElementById('di-lang');
    lang.value = 'python';
    lang.dispatchEvent(new Event('change', { bubbles: true }));
    const continuous = document.getElementById('di-continuous');
    continuous.checked = true;
    continuous.dispatchEvent(new Event('change', { bubbles: true }));
    const filter = document.getElementById('di-filter');
    filter.value = '#save';
    filter.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(extensionPage.locator('#di-lang')).toHaveValue('python');

  await extensionPage.evaluate(() => document.getElementById('di-reset').click());
  await expect(extensionPage.locator('#di-toast')).toContainText('Panel settings reset');
  const state = await extensionPage.evaluate(() => ({
    lang: document.getElementById('di-lang').value,
    continuous: document.getElementById('di-continuous').checked,
    unique: document.getElementById('di-unique').checked,
    await: document.getElementById('di-await').checked,
    filter: document.getElementById('di-filter').value,
    expand: document.getElementById('di-expand').textContent
  }));
  expect(state).toEqual({ lang: 'js', continuous: false, unique: false, await: false, filter: '', expand: 'Collapse all' });
});

test('panel sanitizes corrupted persisted settings on reload', async () => {
  await extensionPage.evaluate(() => chrome.storage.local.set({
    'di:panel:settings': {
      lang: 'ruby', await: 'yes', unique: 1, continuous: 0,
      driverBase: 'nonsense', driver: 42, healText: {}, collapsed: 'no',
      strategy: 'bogus'
    }
  }));
  await extensionPage.reload();

  await expect.poll(() => extensionPage.evaluate(() => ({
    lang: document.getElementById('di-lang').value,
    await: document.getElementById('di-await').checked,
    unique: document.getElementById('di-unique').checked,
    continuous: document.getElementById('di-continuous').checked,
    driverBase: document.getElementById('di-driver-base').value,
    driver: document.getElementById('di-driver-template').value,
    strategy: document.getElementById('di-strategy').value
  })), { timeout: 10000 }).toEqual({
    lang: 'js', await: true, unique: true, continuous: false,
    driverBase: 'css', driver: '', strategy: 'all'
  });
});

test('panel healing keeps the original count and separates ambiguous suggestions from fixes', async () => {
  await fixturePage.goto(baseURL);
  await fixturePage.waitForLoadState('domcontentloaded');
  await fixturePage.bringToFront();
  const ready = await waitFor(async () => {
    const response = await sendToFixture({ type: 'DI_PING' }, { frameId: 0 });
    return response && response.ok ? response : null;
  }, 10000);
  expect(ready).toBeTruthy();

  await extensionPage.evaluate(() => {
    const input = document.getElementById('di-heal-input');
    input.value = '.rowbtn\n#definitely-missing';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('di-heal-check').click();
  });
  await expect.poll(() => extensionPage.evaluate(() =>
    [...document.querySelectorAll('#di-heal-results .heal-row')].every((row) => !/status-(pending|checking)/.test(row.className))
  ), { timeout: 15000 }).toBe(true);
  const checked = await extensionPage.evaluate(() =>
    [...document.querySelectorAll('#di-heal-results .heal-row')].map((row) => row.className)
  );
  expect(checked.some((value) => value.includes('status-many'))).toBe(true);
  expect(checked.some((value) => value.includes('status-broken'))).toBe(true);

  await applyHealingFix();
  await expect(extensionPage.locator('#di-heal-results .status-suggestion')).toContainText('First-match suggestion');

  const result = await extensionPage.evaluate(() => {
    const fixedRow = document.querySelector('#di-heal-results .heal-row.status-suggestion');
    return {
      fixedRows: document.querySelectorAll('#di-heal-results .heal-row.status-fixed').length,
      original: fixedRow ? fixedRow.querySelector('.heal-selector').textContent : null,
      fix: fixedRow && fixedRow.querySelector('.heal-fix code') ? fixedRow.querySelector('.heal-fix code').textContent : null,
      failedRows: document.querySelectorAll('#di-heal-results .heal-row.status-fix-failed').length
    };
  });
  expect(result.fixedRows).toBe(0);
  const downloading = extensionPage.waitForEvent('download');
  await extensionPage.evaluate(() => document.getElementById('di-heal-json').click());
  const report = JSON.parse(fs.readFileSync(await (await downloading).path(), 'utf8'));
  const ambiguous = report.results.find(row => row.original === '.rowbtn');
  expect(ambiguous).toMatchObject({ status: 'suggestion', fixed: null, suggestion: result.fix });
  expect(ambiguous.count).toBeGreaterThan(1);
  await extensionPage.evaluate(() => {
    const input = document.getElementById('di-heal-input');
    input.value = '#edited';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(extensionPage.locator('#di-heal-json')).toBeDisabled();
  await expect(extensionPage.locator('#di-heal-results .heal-row')).toHaveCount(0);
  expect(result.original).toBe('.rowbtn');
  expect(result.fix).toBeTruthy();
  expect(result.fix).not.toBe('.rowbtn');
  expect(result.failedRows).toBe(1);

  const verified = await sendToFixture({ type: 'DI_TEST', locatorType: 'auto', value: result.fix }, { frameId: 0 });
  expect(verified).toMatchObject({ ok: true, count: 1 });
});

test('panel records, verifies and converts the same Selenium XPath locally', async () => {
  await fixturePage.bringToFront();
  await fixturePage.goto(baseURL);
  await expect(extensionPage.locator('#di-empty')).toBeVisible();
  const script = 'driver.findElement(By.xpath("//h1"))';
  await extensionPage.evaluate(script => {
    const input = document.getElementById('di-heal-input');
    input.value = script;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('di-heal-check').click();
    document.getElementById('di-xpath-script').value = script + ';\n' + script + ';\nBy.xpath("//missing")';
    document.getElementById('di-xpath-check').click();
    document.getElementById('studio-locator').value = script;
    document.getElementById('studio-convert').click();
    document.getElementById('di-pom-record').click();
  }, script);
  await expect(extensionPage.locator('#di-heal-results .status-ok')).toContainText('//h1');
  await expect(extensionPage.locator('#di-xpath-results')).toContainText('2 in script · 1 page match');
  await expect(extensionPage.locator('#di-xpath-results')).toContainText('0 page matches');
  const copiedXPath = await extensionPage.evaluate(() => {
    const clipboard = navigator.clipboard;
    let value;
    Object.defineProperty(clipboard, 'writeText', { configurable: true, value: async text => { value = text; } });
    try { document.querySelector('[aria-label="Copy XPath //missing"]').click(); }
    finally { delete clipboard.writeText; }
    return value;
  });
  expect(copiedXPath).toBe('//missing');
  await expect(extensionPage.locator('#studio-converted')).toHaveValue('page.locator("xpath=//h1")');
  await startPicking();
  await clickElement(fixturePage.locator('#save'));
  await expect(extensionPage.locator('#di-pom-output')).toHaveValue(/this\.save = page\.locator/);
  await extensionPage.evaluate(() => {
    document.getElementById('studio-current').click();
    document.getElementById('studio-url').value = 'https://example.test/checkout';
    document.getElementById('studio-action').value = 'visible';
    document.getElementById('studio-add').click();
  });
  expect(await extensionPage.locator('#studio-code').inputValue()).toContain('await page.goto("https://example.test/checkout")');
  await expect(extensionPage.locator('#studio-code')).toHaveValue(/await expect\(page\.getByTestId\('save-btn'\)\)\.toBeVisible/);
  await expect(extensionPage.locator('#di-html')).toHaveValue(/<button.*Save changes/);
  const yaml = await extensionPage.locator('#di-yaml').inputValue();
  expect(yaml).toContain('Save changes');
  await expect(fixturePage.locator('#save')).toMatchAriaSnapshot(yaml);
  await expect(extensionPage.locator('#di-assertion')).toHaveValue(/toMatchAriaSnapshot/);
  expect(errors).toEqual([]);
});

test('panel removes legacy Web Storage history, handoff and pasted batch text on opening', async () => {
  await extensionPage.evaluate(async () => {
    localStorage.setItem('di:panel:history', '[{"url":"private"}]');
    localStorage.setItem('di:panel:focus', '{"target":"tester","value":"private"}');
    localStorage.setItem('di:panel:settings', '{"healText":"private"}');
    await chrome.storage.local.set({ 'di:panel:settings': { healText: 'private', lang: 'js' } });
  });
  await extensionPage.reload();
  await expect.poll(() => extensionPage.evaluate(async () => ({
    history: localStorage.getItem('di:panel:history'),
    focus: localStorage.getItem('di:panel:focus'),
    fallback: JSON.parse(localStorage.getItem('di:panel:settings'))?.healText || '',
    batch: (await chrome.storage.local.get('di:panel:settings'))['di:panel:settings'].healText
  }))).toEqual({ history: null, focus: null, fallback: '', batch: '' });
  await expect(extensionPage.locator('#di-heal-input')).toHaveValue('');
  await extensionPage.evaluate(() => localStorage.removeItem('di:panel:settings'));
});

test('legacy history preference does not opt in to session history', async () => {
  await extensionPage.evaluate(async () => {
    await chrome.storage.local.set({ 'di:preferences': { history: true } });
    await chrome.storage.session.remove('di:panel:history');
  });
  await extensionPage.reload();
  await expect(extensionPage.locator('#di-pref-form [name="history"]')).not.toBeChecked();
  await expect(extensionPage.locator('#di-status')).not.toContainText('Open a page, then pick');
  await startPicking();
  await clickElement(fixturePage.locator('#save'));
  // A restored pick uses a different status. A fresh capture queues the
  // history write before publishing this status, so drain that same lock.
  await expect(extensionPage.locator('#di-status')).toContainText('button#save captured');
  await extensionPage.evaluate(() => navigator.locks.request('di:panel:history', () => {}));
  expect(await extensionPage.evaluate(() => chrome.storage.local.get('di:panel:history'))).toEqual({});
  expect(await extensionPage.evaluate(async () => (await chrome.storage.session.get('di:panel:history'))['di:panel:history'] || [])).toEqual([]);
  await extensionPage.evaluate(() => chrome.storage.local.remove('di:preferences'));
});

test('turning off session history clears previously recorded picks', async () => {
  await extensionPage.evaluate(() => {
    const form = document.getElementById('di-pref-form');
    form.elements.history.checked = true;
    form.requestSubmit();
  });
  await expect.poll(async () => (await extensionPage.evaluate(() => chrome.storage.local.get('di:preferences')))['di:preferences']?.sessionHistory).toBe(true);
  await startPicking();
  await clickElement(fixturePage.locator('#save'));
  await expect.poll(async () => ((await extensionPage.evaluate(() => chrome.storage.session.get('di:panel:history')))['di:panel:history'] || []).length).toBeGreaterThan(0);
  await extensionPage.evaluate(() => {
    const form = document.getElementById('di-pref-form');
    form.elements.history.checked = false;
    form.requestSubmit();
  });
  await expect.poll(async () => ((await extensionPage.evaluate(() => chrome.storage.session.get('di:panel:history')))['di:panel:history'] || []).length).toBe(0);
});

test('custom attributes, quotes, privacy and Playwright target apply across picks', async () => {
  await fixturePage.bringToFront();
  await fixturePage.evaluate(() => {
    const button = document.getElementById('save');
    button.setAttribute('data-qa', 'unique-qa');
    button.setAttribute('value', 'redact-this');
  });
  const configure = version => extensionPage.evaluate(version => {
    const form = document.getElementById('di-pref-form');
    form.elements.testId.value = 'data-qa';
    form.elements.quote.value = 'double';
    form.elements.excluded.value = 'id, class';
    form.elements.noAttributes.checked = version === '17';
    form.elements.disableSuggestions.checked = version === '17';
    form.elements.history.checked = false;
    form.elements.version.value = version;
    form.requestSubmit();
  }, version);
  await configure('49');
  await expect.poll(async () => (await sendToFixture({
    type: 'DI_TEST', locatorType: 'playwright', value: 'page.getByTestId("unique-qa")'
  }, { frameId: 0 })).count).toBe(1);
  await extensionPage.evaluate(() => document.getElementById('di-clear-history').click());
  await startPicking();
  await clickElement(fixturePage.locator('#save'));
  await expect(extensionPage.locator('#di-pw')).toContainText('getByTestId("unique-qa")');
  await expect(extensionPage.locator('#di-css')).not.toContainText('#save');
  await expect(extensionPage.locator('#di-html')).not.toHaveValue(/redact-this/);
  await extensionPage.evaluate(() => {
    document.getElementById('studio-clear').click();
    document.getElementById('studio-current').click();
    document.getElementById('studio-output').value = 'playwright';
    document.getElementById('studio-action').value = 'visible';
    document.getElementById('studio-add').click();
  });
  await expect(extensionPage.locator('#studio-code')).toHaveValue(/testIdAttribute: "data-qa"/);
  await configure('17');
  await expect(extensionPage.locator('#di-assertion')).toHaveValue(/Requires Playwright/);
  await startPicking();
  await clickElement(fixturePage.locator('#email'));
  await expect(extensionPage.locator('#di-html')).toHaveValue(/type="email"/);
  await expect(extensionPage.locator('#di-pw')).not.toContainText('getBy');
  await expect(extensionPage.locator('#di-input')).toHaveAttribute('aria-autocomplete', 'none');
  await expect.poll(async () => {
    const pick = await fixtureLastPayload();
    return pick?.element.id === 'email' && pick.css.candidates.every(row => !row.selector.includes('[')) &&
      pick.xpath.candidates.every(row => !row.xpath.includes('@'));
  }).toBe(true);
  expect(await extensionPage.evaluate(async () => (await chrome.storage.session.get('di:panel:history'))['di:panel:history'] || [])).toEqual([]);
  expect(errors).toEqual([]);
});

test('recorded page object copy and download preserve the Page for reserved element IDs', async () => {
  // Exercise the default XPath strategy even after a test has disabled ID attributes.
  await extensionPage.evaluate(() => chrome.storage.local.remove('di:preferences'));
  await fixturePage.bringToFront();
  await fixturePage.goto(baseURL);
  const names = ['page', 'save', 'constructor', '__proto__', 'prototype', 'then', 'page2'];
  await fixturePage.evaluate(names => {
    document.body.replaceChildren(...names.map(id => {
      const button = document.createElement('button');
      button.id = id;
      button.textContent = 'Save';
      return button;
    }));
  }, names);
  await extensionPage.evaluate(() => document.getElementById('di-pom-clear').click());
  for (const [i, id] of names.entries()) {
    await startPicking();
    await clickElement(fixturePage.locator('#' + id));
    await expect(extensionPage.locator('#di-html')).toHaveValue(`<button id="${id}">Save</button>`);
    await extensionPage.evaluate(() => document.getElementById('di-pom-add').click());
    await expect(extensionPage.locator('#di-pom-count')).toHaveText(`${i + 1} recorded`);
  }
  const preview = await extensionPage.locator('#di-pom-output').inputValue();
  // Capture the exact clipboard payload without changing the machine clipboard.
  const copied = await extensionPage.evaluate(async () => {
    const clipboard = navigator.clipboard;
    let value;
    Object.defineProperty(clipboard, 'writeText', { configurable: true, value: async text => { value = text; } });
    try { document.getElementById('di-pom-copy').click(); } finally { delete clipboard.writeText; }
    return value;
  });
  const exported = extensionPage.waitForEvent('download');
  await extensionPage.evaluate(() => document.getElementById('di-pom-export').click());
  const download = await exported;
  expect(download.suggestedFilename()).toBe('page-objects.js');
  const source = fs.readFileSync(await download.path(), 'utf8');
  expect(source).toBe(preview);
  expect(copied).toBe(source);
  const { PageObjects } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
  const page = { locator: xpath => ({ xpath }) };
  const model = new PageObjects(page);
  expect(model.page).toBe(page);
  expect(model.constructor).toBe(PageObjects);
  expect(Object.getPrototypeOf(model)).toBe(PageObjects.prototype);
  expect(model.then).toBeUndefined();
  expect(model.page2.xpath).toContain("'page'");
  expect(model.save.xpath).toContain("'save'");
  const csvPending = extensionPage.waitForEvent('download');
  await extensionPage.evaluate(() => document.getElementById('di-pom-export-csv').click());
  const csvDownload = await csvPending;
  expect(csvDownload.suggestedFilename()).toBe('page-objects.csv');
  const csv = fs.readFileSync(await csvDownload.path(), 'utf8');
  expect(csv).toContain('"page2","page.locator(');
  expect(csv).not.toContain(baseURL);
  await extensionPage.evaluate(() => document.querySelector('#di-pom-rows button').click());
  await expect(extensionPage.locator('#di-pom-rows tr')).toHaveCount(names.length - 1);
  expect(await extensionPage.locator('#di-pom-output').inputValue()).not.toContain("@id='page'");
  expect(Object.values(model).slice(1).map(locator => locator.xpath)).toEqual(names.map(id => `//*[@id='${id}']`));
  expect(errors).toEqual([]);
});

test('Auto treats quoted frameLocator as text and autocomplete replaces the entire attribute at mid-name', async () => {
  await fixturePage.bringToFront();
  await fixturePage.goto(baseURL);
  const literal = "Example .frameLocator('#inner')";
  await fixturePage.evaluate(text => {
    const target = document.createElement('button');
    target.textContent = text;
    target.setAttribute('data-qa', 'save');
    document.body.replaceChildren(target);
  }, literal);
  expect(fixturePage.frames()).toHaveLength(1);
  const target = fixturePage.getByText(literal, { exact: true });
  await expect(target).toHaveCount(1);
  await extensionPage.evaluate(text => {
    document.getElementById('di-type').value = 'auto';
    document.getElementById('di-input').value = `page.getByText(${JSON.stringify(text)}, { exact: true })`;
    document.getElementById('di-test').click();
  }, literal);
  await expect(extensionPage.locator('#di-result')).toContainText('Valid PLAYWRIGHT: 1 match');
  await expect(target).toHaveCSS('outline-style', 'solid');
  await extensionPage.evaluate(() => document.getElementById('di-clear').click());
  await startPicking();
  await clickElement(target);
  await expect(extensionPage.locator('#di-html')).toHaveValue(/data-qa="save"/);
  await extensionPage.evaluate(() => {
    const input = document.getElementById('di-input');
    input.focus();
    input.value = '//*[@data-]';
    const pos = '//*[@da'.length;
    input.setSelectionRange(pos, pos);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const option = extensionPage.getByRole('option', { name: "@data-qa='save'", exact: true });
  await expect(option).toBeVisible();
  await option.click();
  await expect(extensionPage.locator('#di-input')).toHaveValue("//*[@data-qa='save']");
  await expect(extensionPage.locator('#di-suggestions')).toBeHidden();
  await expect(extensionPage.locator('#di-live-badge')).toHaveText('xpath · 1');
  expect(errors).toEqual([]);
});

test('tester and locator rows compare the selected node and refresh counts', async () => {
  // Earlier cases exercise persisted filters. Keep the row visible at 2 and 0 matches.
  await extensionPage.locator('#di-unique').uncheck();
  await fixturePage.goto(baseURL);
  await fixturePage.bringToFront();
  await startPicking();
  await clickElement(fixturePage.locator('#save'));
  await expect(extensionPage.locator('#di-html')).toHaveValue(/id="save"/);
  const runTest = async (value) => {
    await extensionPage.evaluate((selector) => {
      const input = document.getElementById('di-input');
      input.value = selector;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('di-type').value = 'css';
      document.getElementById('di-test').click();
    }, value);
  };
  await runTest('#save');
  await expect(extensionPage.locator('#di-result')).toContainText('matches picked element');
  await runTest('#email');
  await expect(extensionPage.locator('#di-result')).toContainText('different element');
  await expect(extensionPage.locator('#di-result')).toHaveClass(/warn/);

  const row = extensionPage.locator('#di-css .loc-row').filter({ has: extensionPage.locator('code.loc-value', { hasText: /^#save$/ }) }).first();
  await expect(row).toContainText('unique');
  await expect(row).toContainText('Recommended');
  await fixturePage.evaluate(() => document.body.appendChild(document.querySelector('#save').cloneNode(true)));
  await row.locator('button[title="Test & highlight"]').click();
  await expect(extensionPage.locator('#di-result')).toContainText('matches picked element');
  await expect(row.locator('.pill.count')).toContainText('2');
  await expect(row).not.toContainText('unique');
  await expect(row).not.toContainText('Recommended');
  await fixturePage.evaluate(() => document.querySelectorAll('#save').forEach(node => node.remove()));
  await row.locator('button[title="Test & highlight"]').click();
  await expect(extensionPage.locator('#di-result')).toContainText('0 matches');
  await expect(extensionPage.locator('#di-result')).toContainText('picked element detached');
  await expect(row).toContainText('no match');
  await fixturePage.evaluate(() => { const replacement = document.createElement('button'); replacement.id = 'save'; document.body.appendChild(replacement); });
  await row.locator('button[title="Test & highlight"]').click();
  await expect(extensionPage.locator('#di-result')).toContainText('picked element detached');
  await expect(row).toContainText('unique');
  await expect(row).not.toContainText('no match');
  await expect(row).not.toContainText('Recommended');
  await runTest('[');
  await expect(extensionPage.locator('#di-result')).toContainText('Invalid CSS');
  await fixturePage.goto(baseURL);
});

test('tester ignores a delayed response for a previous pick', async () => {
  await fixturePage.goto(baseURL);
  await startPicking();
  await clickElement(fixturePage.locator('#save'));
  await expect(extensionPage.locator('#di-html')).toHaveValue(/id="save"/);
  await extensionPage.evaluate(() => {
    const original = chrome.tabs.sendMessage.bind(chrome.tabs);
    window.__restoreDelayedTest = () => { chrome.tabs.sendMessage = original; };
    chrome.tabs.sendMessage = (...args) => {
      const request = original(...args);
      return args[1].type === 'DI_TEST' && args[1].highlight
        ? request.then(value => new Promise(resolve => setTimeout(() => resolve(value), 800)))
        : request;
    };
    document.getElementById('di-input').value = '#save';
    document.getElementById('di-type').value = 'css';
    document.getElementById('di-test').click();
  });
  await startPicking();
  await clickElement(fixturePage.locator('#email'));
  await expect(extensionPage.locator('#di-html')).toHaveValue(/id="email"/);
  await extensionPage.evaluate(() => { document.getElementById('di-result').textContent = 'new selection'; });
  await extensionPage.waitForTimeout(1000);
  await expect(extensionPage.locator('#di-result')).toHaveText('new selection');
  await extensionPage.evaluate(() => window.__restoreDelayedTest());
});

test.describe('reset storage outcomes', () => {
  for (const failure of ['none', 'preferences', 'panel settings', 'history cleanup']) {
    test(`reset reports ${failure === 'none' ? 'success' : failure + ' failure'}`, async () => {
      await extensionPage.evaluate(async () => {
        await chrome.storage.local.set({
          'di:preferences': { sessionHistory: true, testId: 'data-example' },
          'di:panel:settings': { lang: 'python' }
        });
      });
      await extensionPage.reload();
      await expect(extensionPage.locator('#di-pref-form [name="history"]')).toBeChecked();
      await expect(extensionPage.locator('#di-lang')).toHaveValue('python');
      await expect(extensionPage.locator('#di-status')).not.toContainText('Open a page, then pick');
      await extensionPage.evaluate(async failure => {
        await chrome.storage.session.set({
          'di:panel:history': [{ type: 'css', value: '#dummy', count: 1, at: 123 }]
        });
        const local = chrome.storage.local;
        const session = chrome.storage.session;
        const set = local.set;
        const remove = session.remove;
        window.__restoreResetStorage = () => { local.set = set; session.remove = remove; };
        local.set = function (items, ...args) {
          if ((failure === 'preferences' && Object.hasOwn(items, 'di:preferences')) ||
              (failure === 'panel settings' && Object.hasOwn(items, 'di:panel:settings'))) {
            return Promise.reject(new Error('simulated storage failure'));
          }
          return set.call(local, items, ...args);
        };
        session.remove = function (keys, ...args) {
          if (failure === 'history cleanup' && (keys === 'di:panel:history' ||
              (Array.isArray(keys) && keys.includes('di:panel:history')))) {
            return Promise.reject(new Error('simulated storage failure'));
          }
          return remove.call(session, keys, ...args);
        };
      }, failure);
      try {
        await extensionPage.locator('#di-reset').click();
        const status = extensionPage.locator('#di-status');
        if (failure === 'none') {
          await expect(status).toContainText('Panel settings reset');
        } else {
          await expect(status).toContainText('Reset incomplete');
          await expect(status).toContainText(failure);
          await expect(extensionPage.locator('#di-toast')).not.toContainText('Panel settings reset');
        }
        const stored = await extensionPage.evaluate(async () => ({
          local: await chrome.storage.local.get(['di:preferences', 'di:panel:settings']),
          session: await chrome.storage.session.get('di:panel:history')
        }));
        expect(stored.local['di:preferences'].sessionHistory === true).toBe(failure === 'preferences');
        expect(stored.local['di:panel:settings'].lang).toBe(failure === 'panel settings' ? 'python' : 'js');
        expect(stored.session['di:panel:history'] || []).toEqual(failure === 'history cleanup'
          ? [{ type: 'css', value: '#dummy', count: 1, at: 123 }] : []);
      } finally {
        await extensionPage.evaluate(async () => {
          window.__restoreResetStorage();
          await chrome.storage.local.remove(['di:preferences', 'di:panel:settings']);
          await chrome.storage.session.remove('di:panel:history');
        });
      }
    });
  }
});

// Pause after the real probe has returned so changes occur between discovery and dispatch.
const pauseActionProbe = async (selector, phase) => {
  await extensionPage.evaluate(({ selector, phase }) => {
    window.__actionExecute = chrome.scripting.executeScript.bind(chrome.scripting);
    window.__actionProbeReady = false;
    chrome.scripting.executeScript = async (...args) => {
      const result = await window.__actionExecute(...args);
      if (args[0].args?.[4] === phase) {
        window.__actionProbeReady = true;
        await new Promise((resolve) => { window.__releaseActionProbe = resolve; });
      }
      return result;
    };
    document.getElementById('di-input').value = selector;
    document.getElementById('di-type').value = 'css';
    document.getElementById('di-click').click();
  }, { selector, phase });
  await expect.poll(() => extensionPage.evaluate(() => window.__actionProbeReady)).toBe(true);
};

const releaseActionProbe = async () => {
  await extensionPage.evaluate(() => window.__releaseActionProbe());
  await expect.poll(() => extensionPage.evaluate(() => document.getElementById('di-click').disabled)).toBe(false);
};

const restoreActionProbe = async () => {
  await extensionPage.evaluate(() => {
    if (window.__releaseActionProbe) window.__releaseActionProbe();
    if (window.__actionExecute) chrome.scripting.executeScript = window.__actionExecute;
    delete window.__actionExecute;
    delete window.__releaseActionProbe;
    delete window.__actionProbeReady;
  });
};

for (const type of ['css', 'xpath']) {
  test(`action refuses ${type} matches in multiple frames`, async () => {
    await fixturePage.goto(baseURL);
    await fixturePage.bringToFront();
    await fixturePage.frameLocator('#frame').locator('#inner').waitFor();
    await fixturePage.evaluate(() => {
      window.__raceClicks = 0;
      document.addEventListener('click', () => window.__raceClicks++);
      const button = document.querySelector('#frame').contentDocument.createElement('button');
      button.id = 'save';
      button.onclick = () => { window.parent.__raceClicks++; };
      document.querySelector('#frame').contentDocument.body.append(button);
    });
    await extensionPage.evaluate(({ type }) => {
      document.getElementById('di-type').value = type;
      document.getElementById('di-input').value = type === 'css' ? '#save' : "//*[@id='save']";
      document.getElementById('di-click').click();
    }, { type });
    await expect.poll(() => extensionPage.evaluate(() => document.getElementById('di-click').disabled)).toBe(false);
    await expect(extensionPage.locator('#di-result')).toContainText(/matched 2 elements/i);
    expect(await fixturePage.evaluate(() => window.__raceClicks)).toBe(0);
  });
}

for (const change of ['replacement', 'navigation', 'tab switch', 'window switch']) {
  test(`action does not dispatch after ${change} during its probe`, async () => {
    await fixturePage.goto(baseURL);
    await fixturePage.bringToFront();
    await fixturePage.evaluate(() => {
      sessionStorage.setItem('raceClicks', '0');
      document.addEventListener('click', () => sessionStorage.setItem('raceClicks', String(Number(sessionStorage.getItem('raceClicks')) + 1)));
    });
    let other;
    let otherWindowId;
    try {
      await pauseActionProbe('#save', change === 'replacement' ? 'confirm' : false);
      if (change === 'replacement') {
        await fixturePage.evaluate(() => {
          const old = document.getElementById('save');
          old.replaceWith(old.cloneNode(true));
        });
      } else if (change === 'navigation') {
        await fixturePage.reload();
        await fixturePage.evaluate(() => document.addEventListener('click', () => sessionStorage.setItem('raceClicks', '1')));
      } else if (change === 'tab switch') {
        other = await context.newPage();
        await other.goto(baseURL);
        await other.bringToFront();
      } else {
        otherWindowId = await extensionPage.evaluate(async (url) => (await chrome.windows.create({ url, focused: true })).id, baseURL);
      }
      await releaseActionProbe();
      if (change === 'replacement') await expect(extensionPage.locator('#di-result')).toContainText(/changed/i);
      expect(await fixturePage.evaluate(() => sessionStorage.getItem('raceClicks'))).toBe('0');
      await expect(extensionPage.locator('#di-result')).not.toContainText('Clicked <button>');
    } finally {
      await restoreActionProbe();
      if (other) await other.close();
      if (otherWindowId != null) await extensionPage.evaluate((id) => chrome.windows.remove(id), otherWindowId);
      await fixturePage.bringToFront();
    }
  });
}

test('final injection pins the probed document even if the tab reloads before Chrome receives it', async () => {
  await fixturePage.goto(baseURL);
  await fixturePage.bringToFront();
  await fixturePage.frameLocator('#frame').locator('#inner').waitFor();
  try {
    await extensionPage.evaluate(() => {
      const execute = chrome.scripting.executeScript.bind(chrome.scripting);
      window.__actionExecute = execute;
      window.__actionTrace = {};
      chrome.scripting.executeScript = async (request) => {
        const phase = request.args?.[4];
        if (phase === true) {
          window.__actionTrace.dispatch = request.target;
          await new Promise(resolve => { window.__releaseActionProbe = resolve; });
        }
        const entries = await execute(request);
        if (phase === false) {
          window.__actionTrace.probed = entries.find(entry => entry.result?.matched === 1)?.documentId;
        }
        return entries;
      };
      document.getElementById('di-type').value = 'css';
      document.getElementById('di-input').value = '#inner';
      document.getElementById('di-click').click();
    });
    await expect.poll(() => extensionPage.evaluate(() => !!window.__actionTrace.dispatch)).toBe(true);
    const trace = await extensionPage.evaluate(() => window.__actionTrace);
    expect(trace.probed).toBeTruthy();
    expect(trace.dispatch).toEqual({ tabId: fixtureTabId, documentIds: [trace.probed] });
    await fixturePage.reload();
    await fixturePage.frameLocator('#frame').locator('#inner').waitFor();
    await fixturePage.evaluate(() => {
      window.__afterReload = 0;
      document.querySelector('#frame').contentDocument.addEventListener('click', () => window.__afterReload++);
    });
    await releaseActionProbe();
    expect(await fixturePage.evaluate(() => window.__afterReload)).toBe(0);
  } finally {
    await restoreActionProbe();
    await extensionPage.evaluate(() => { delete window.__actionTrace; });
  }
});

test('picker warns when a same-origin inner frame has a cross-origin ancestor', async () => {
  await fixturePage.goto(baseURL);
  await fixturePage.bringToFront();
  await fixturePage.evaluate(url => {
    const frame = document.createElement('iframe');
    frame.id = 'cross-parent';
    frame.src = url;
    frame.style.cssText = 'width: 500px; height: 300px';
    document.body.append(frame);
  }, crossOriginURL);
  await expect.poll(() => fixturePage.frames().some(frame => frame.url() === crossOriginURL)).toBe(true);
  const parent = fixturePage.frames().find(frame => frame.url() === crossOriginURL);
  await parent.waitForSelector('#cross-target');
  const childURL = `${crossOriginURL}?inner`;
  await parent.evaluate(url => {
    const frame = document.createElement('iframe');
    frame.id = 'same-origin-child';
    frame.src = url;
    document.body.append(frame);
  }, childURL);
  await expect.poll(() => fixturePage.frames().some(frame => frame.url() === childURL)).toBe(true);
  const child = fixturePage.frames().find(frame => frame.url() === childURL);
  await child.waitForSelector('#cross-target');
  await child.locator('#cross-target').evaluate(el => { el.id = 'inner-cross-target'; });
  await startPicking();
  await clickElement(child.locator('#inner-cross-target'));
  const payload = await waitFor(async () => {
    const value = await fixtureLastPayload();
    return value?.element.id === 'inner-cross-target' ? value : null;
  }, 10000);
  expect(payload).toBeTruthy();
  expect(payload.frame.depth).toBe(1);
  expect(payload.frame.chain[0].id).toBe('same-origin-child');
  expect(payload.frame.crossOrigin).toBe(true);
  await expect(extensionPage.locator('#di-boundary-warning')).toBeVisible();
  await expect(extensionPage.locator('#di-boundary-warning')).toContainText('Cross-origin frame');
});

for (const frameKind of ['visible', 'hidden', 'nested', 'nested-hidden']) {
  test(`action refuses a target in a ${frameKind} cross-origin frame`, async () => {
    await fixturePage.goto(baseURL);
    await fixturePage.bringToFront();
    await fixturePage.frameLocator('#frame').locator('#inner').waitFor();
    await fixturePage.evaluate(({ url, frameKind }) => {
      const parentFrame = document.querySelector('#frame');
      if (frameKind === 'nested-hidden') parentFrame.hidden = true;
      const owner = frameKind.startsWith('nested') ? parentFrame.contentDocument : document;
      const frame = owner.createElement('iframe');
      frame.id = 'cross-frame';
      frame.src = url;
      if (frameKind === 'hidden') frame.style.display = 'none';
      owner.body.append(frame);
    }, { url: crossOriginURL, frameKind });
    await expect.poll(() => fixturePage.frames().some((frame) => frame.url() === crossOriginURL)).toBe(true);
    const crossFrame = fixturePage.frames().find((frame) => frame.url() === crossOriginURL);
    await crossFrame.waitForSelector('#cross-target', { state: 'attached' });
    await extensionPage.evaluate(() => {
      document.getElementById('di-type').value = 'css';
      document.getElementById('di-input').value = '#cross-target';
      document.getElementById('di-click').click();
    });
    await expect(extensionPage.locator('#di-result')).toContainText(/cross-origin/i);
    expect(await crossFrame.evaluate(() => window.crossClicks)).toBe(0);
  });
}

test('action refuses a duplicate added after confirmation and before dispatch', async () => {
  await fixturePage.goto(baseURL);
  await fixturePage.bringToFront();
  await fixturePage.frameLocator('#frame').locator('#inner').waitFor();
  await fixturePage.evaluate(() => {
    window.__lateClicks = 0;
    document.addEventListener('click', () => window.__lateClicks++);
  });
  try {
    await pauseActionProbe('#save', 'confirm');
    await fixturePage.evaluate(() => {
      const button = document.createElement('button');
      button.id = 'save';
      document.body.append(button);
    });
    await releaseActionProbe();
    await expect(extensionPage.locator('#di-result')).toContainText(/matched 2 elements/i);
    expect(await fixturePage.evaluate(() => window.__lateClicks)).toBe(0);
    await expect(extensionPage.locator('#di-result')).not.toContainText('Clicked <button>');
  } finally {
    await restoreActionProbe();
  }
});

for (const change of ['cross-origin duplicate', 'window switch']) {
  test(`action refuses ${change} immediately before final injection`, async () => {
    await fixturePage.goto(baseURL);
    await fixturePage.bringToFront();
    await fixturePage.evaluate((url) => {
      window.__dispatchClicks = 0;
      document.addEventListener('click', () => window.__dispatchClicks++);
      const frame = document.createElement('iframe');
      frame.src = url;
      document.body.append(frame);
    }, crossOriginURL);
    await expect.poll(() => fixturePage.frames().some((frame) => frame.url() === crossOriginURL)).toBe(true);
    const crossFrame = fixturePage.frames().find((frame) => frame.url() === crossOriginURL);
    await crossFrame.waitForSelector('#cross-target');
    let otherWindowId;
    try {
      await extensionPage.evaluate(() => {
        const execute = chrome.scripting.executeScript.bind(chrome.scripting);
        window.__actionExecute = execute;
        window.__dispatchReady = false;
        chrome.scripting.executeScript = async (request) => {
          if (request.args?.[4] === true) {
            window.__dispatchReady = true;
            await new Promise((resolve) => { window.__releaseActionProbe = resolve; });
          }
          return execute(request);
        };
        document.getElementById('di-type').value = 'css';
        document.getElementById('di-input').value = '#save';
        document.getElementById('di-click').click();
      });
      await expect.poll(() => extensionPage.evaluate(() => window.__dispatchReady)).toBe(true);
      if (change === 'cross-origin duplicate') {
        await crossFrame.evaluate(() => {
          const button = document.createElement('button');
          button.id = 'save';
          button.onclick = () => window.crossClicks++;
          document.body.append(button);
        });
      } else {
        otherWindowId = await extensionPage.evaluate(async (url) => (await chrome.windows.create({ url, focused: true })).id, baseURL);
      }
      await releaseActionProbe();
      await expect(extensionPage.locator('#di-result')).toContainText(/changed/i);
      expect(await fixturePage.evaluate(() => window.__dispatchClicks)).toBe(0);
      expect(await crossFrame.evaluate(() => window.crossClicks)).toBe(0);
      await expect(extensionPage.locator('#di-result')).not.toContainText('Clicked <button>');
    } finally {
      await restoreActionProbe();
      await extensionPage.evaluate(() => { delete window.__dispatchReady; });
      if (otherWindowId != null) await extensionPage.evaluate((id) => chrome.windows.remove(id), otherWindowId);
      await fixturePage.bringToFront();
    }
  });
}

test('action reports unknown outcome if the dispatch response is lost after a click', async () => {
  await fixturePage.goto(baseURL);
  await fixturePage.bringToFront();
  await fixturePage.evaluate(() => {
    window.__dispatchClicks = 0;
    document.getElementById('save').addEventListener('click', () => window.__dispatchClicks++);
  });
  try {
    await extensionPage.evaluate(() => {
      const execute = chrome.scripting.executeScript.bind(chrome.scripting);
      window.__actionExecute = execute;
      chrome.scripting.executeScript = async (request) => {
        const result = await execute(request);
        return request.args?.[4] === true ? [] : result;
      };
      document.getElementById('di-type').value = 'css';
      document.getElementById('di-input').value = '#save';
      document.getElementById('di-click').click();
    });
    await expect(extensionPage.locator('#di-result')).toContainText(/outcome unknown/i);
    expect(await fixturePage.evaluate(() => window.__dispatchClicks)).toBe(1);
  } finally {
    await restoreActionProbe();
  }
});

test('Type reports interruption after input replaces the field and skips later events', async () => {
  await fixturePage.goto(baseURL);
  await fixturePage.bringToFront();
  await fixturePage.evaluate(() => {
    const field = document.querySelector('#email');
    window.__typedEvents = [];
    for (const name of ['input', 'change', 'keyup']) {
      field.addEventListener(name, () => {
        window.__typedEvents.push(name);
        if (name === 'input') field.replaceWith(field.cloneNode());
      });
    }
  });
  await extensionPage.evaluate(() => {
    document.getElementById('di-type').value = 'css';
    document.getElementById('di-input').value = '#email';
    document.getElementById('di-type-text').value = 'example@example.test';
    document.getElementById('di-type-action').click();
  });
  await expect(extensionPage.locator('#di-result')).toContainText(/typing interrupted/i);
  await expect(extensionPage.locator('#di-status')).toContainText(/action interrupted/i);
  expect(await fixturePage.evaluate(() => window.__typedEvents)).toEqual(['input']);
});

test('tester navigates real nodes across matching documents without narrowing action scope', async () => {
  await fixturePage.goto(baseURL);
  await fixturePage.bringToFront();
  const child = fixturePage.frameLocator('#frame').locator('#inner');
  await child.evaluate(el => el.classList.add('nav-example'));
  await fixturePage.locator('#save').evaluate(el => el.classList.add('nav-example'));
  const click = id => extensionPage.evaluate(id => document.getElementById(id).click(), id);
  const result = extensionPage.locator('#di-result');
  const marks = () => fixturePage.evaluate(() => [
    document.querySelector('#save'), document.querySelector('#frame').contentDocument.querySelector('#inner')
  ].map(el => Boolean(el.style.outline)));
  try {
    await extensionPage.evaluate(() => {
      document.getElementById('di-all-frames').checked = false;
      document.getElementById('di-type').value = 'css';
      document.getElementById('di-input').value = '.nav-example';
      document.getElementById('di-test').click();
    });
    await expect(result).toContainText('Valid CSS: 1 match');
    await click('di-all-frames');
    await click('di-test');
    await expect(result).toContainText('2 matching documents');
    expect(await marks()).toEqual([true, true]);
    await click('di-next-match');
    await expect(result).toContainText('selected match 2 of 2');
    expect(await marks()).toEqual([false, true]);
    await click('di-next-match');
    await expect(result).toContainText('selected match 1 of 2');
    expect(await marks()).toEqual([true, false]);
    await click('di-prev-match');
    await expect(result).toContainText('selected match 2 of 2');
    expect(await marks()).toEqual([false, true]);
    await click('di-click');
    await expect(result).toContainText(/matched 2/i);
    await child.evaluate(el => el.classList.remove('nav-example'));
    await click('di-next-match');
    await expect(result).toContainText('selected match 1 of 1');
    expect(await marks()).toEqual([true, false]);
    await expect(extensionPage.locator('#di-match-nav')).toHaveAttribute('hidden', '');
  } finally {
    await extensionPage.evaluate(() => {
      document.getElementById('di-all-frames').checked = false;
      document.getElementById('di-clear').click();
    });
  }
});

test('XPath tools fold exact ASCII text and review structural stability', async () => {
  await fixturePage.goto(baseURL);
  await fixturePage.bringToFront();
  await extensionPage.evaluate(() => {
    document.getElementById('di-fold-text').value = 'SAVE changes';
    document.getElementById('di-fold').click();
    document.getElementById('di-test').click();
  });
  await expect(extensionPage.locator('#di-result')).toContainText('Valid XPATH: 1 match');
  expect(await fixturePage.locator('#save').evaluate(el => Boolean(el.style.outline))).toBe(true);
  await extensionPage.evaluate(() => {
    document.getElementById('di-input').value = '/html/body/button[1]';
    document.getElementById('di-stability').click();
  });
  await expect(extensionPage.locator('#di-advice')).toContainText('Positional');
});

test('failed batch verification never exports or offers a unique decoy as a fix', async () => {
  await startHealingExample();
  await extensionPage.evaluate(() => {
    const original = chrome.tabs.sendMessage.bind(chrome.tabs);
    window.restoreProposal = () => { chrome.tabs.sendMessage = original; };
    chrome.tabs.sendMessage = async (...args) => {
      const response = await original(...args);
      if (args[1].type === 'DI_FIX') return { ...response, fixed: '#email', locators: {} };
      return response;
    };
  });
  try {
    await applyHealingFix();
    const failed = extensionPage.locator('#di-heal-results .status-fix-failed');
    await expect(failed).toContainText('could not be confirmed');
    await expect(failed.locator('.heal-fix')).toHaveCount(0);
    const downloading = extensionPage.waitForEvent('download');
    await extensionPage.evaluate(() => document.getElementById('di-heal-json').click());
    const report = JSON.parse(fs.readFileSync(await (await downloading).path(), 'utf8'));
    expect(report.results.find(row => row.status === 'fix-failed').fixed).toBeNull();
  } finally {
    await extensionPage.evaluate(() => { window.restoreProposal(); delete window.restoreProposal; });
  }
});

test('watch samples hidden and transient matches without highlighting and stops on edits', async () => {
  await fixturePage.goto(baseURL);
  await fixturePage.bringToFront();
  const watch = extensionPage.locator('#di-watch');
  const output = extensionPage.locator('#di-watch-result');
  await extensionPage.evaluate(() => {
    document.getElementById('di-input').value = '#transient-demo';
    document.getElementById('di-type').value = 'css';
    document.getElementById('di-watch').click();
  });
  await expect(output).toContainText('Now 0 matches');
  await fixturePage.evaluate(() => {
    const button = document.createElement('button');
    button.id = 'transient-demo';
    button.textContent = 'Temporary';
    button.hidden = true;
    document.body.append(button);
  });
  const target = fixturePage.locator('#transient-demo');
  await expect(output).toContainText('Now 1 match, 0 visible');
  await target.evaluate(node => { node.hidden = false; });
  await expect(output).toContainText('Now 1 match, 1 visible');
  expect(await target.evaluate(node => node.style.outline)).toBe('');
  await target.evaluate(node => node.remove());
  await expect(output).toContainText('Now 0 matches, 0 visible. Range 0–1. Peak visible 1.');
  await extensionPage.evaluate(() => {
    const input = document.getElementById('di-input');
    input.value = '.rowbtn';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('di-fix').click();
  });
  await expect(watch).toHaveAttribute('aria-pressed', 'false');
  await expect(output).toBeEmpty();
  await expect(extensionPage.locator('#di-result')).toContainText('Multiple matches');
  await expect(extensionPage.locator('#di-input')).toHaveValue('.rowbtn');
});

test('no page errors accumulated during the run', async () => {
  expect(errors).toEqual([]);
});
