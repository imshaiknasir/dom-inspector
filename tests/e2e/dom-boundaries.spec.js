'use strict';

const { test, expect } = require('@playwright/test');
const { chromium } = require('playwright-core');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');

test('validation handles nested DOM boundaries and navigation in Chromium', async () => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<!doctype html><title>DOM boundaries</title><body></body>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'di-boundaries-'));
  let context;
  try {
    context = await chromium.launchPersistentContext(dir, {
      channel: 'chromium', headless: true, chromiumSandbox: true,
      args: [`--disable-extensions-except=${root}`, `--load-extension=${root}`]
    });
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${new URL(worker.url()).host}/src/panel/panel.html`);
    const page = await context.newPage();
    await page.goto(url);
    const send = (value, locatorType = 'auto') => panel.evaluate(async ({ url, value, locatorType }) => {
      const tab = (await chrome.tabs.query({})).find((item) => item.url === url);
      return chrome.tabs.sendMessage(tab.id, { type: 'DI_TEST', value, locatorType, diagnostics: true }, { frameId: 0 });
    }, { url, value, locatorType });
    await expect.poll(async () => {
      try { return (await send('body', 'css')).count; } catch { return 0; }
    }).toBe(1);

    await page.evaluate(() => {
      document.body.innerHTML = '<h6 id="heading">Heading</h6><div id="outer"></div><svg><circle id="svg.dot"></circle></svg><b class="duplicate">Shown</b><b class="duplicate" hidden>Hidden</b>';
      const outer = document.querySelector('#outer').attachShadow({ mode: 'open' });
      outer.innerHTML = '<div id="inner"></div><iframe id="shadow-frame"></iframe>';
      outer.querySelector('#shadow-frame').contentDocument.body.innerHTML = '<button id="shadow-frame-target">Inside</button>';
      outer.querySelector('#inner').attachShadow({ mode: 'open' }).innerHTML = '<button id="shadow:target">Deep</button>';
      const frame = document.createElement('iframe');
      frame.id = 'pact';
      document.body.appendChild(frame);
      const nested = frame.contentDocument.createElement('iframe');
      nested.id = 'inner-frame';
      frame.contentDocument.body.appendChild(nested);
      nested.contentDocument.body.innerHTML = '<button id="frame-target">Frame</button><div id="frame-host"></div>';
      const shadow = nested.contentDocument.querySelector('#frame-host').attachShadow({ mode: 'open' });
      shadow.innerHTML = '<div id="second-host"></div>';
      shadow.querySelector('#second-host').attachShadow({ mode: 'open' }).innerHTML = '<input id="pizza" aria-label="Deep input">';
      const closed = document.createElement('div');
      closed.id = 'jest';
      closed.setAttribute('data-testid', 'closed-example');
      closed.style.cssText = 'display:block;width:100px;height:40px';
      closed.attachShadow({ mode: 'closed' }).innerHTML = '<button>Closed content</button>';
      document.body.appendChild(closed);
    });
    expect(await send('#shadow\\:target', 'css')).toMatchObject({ ok: true, count: 1 });
    expect(await send('#svg\\.dot', 'css')).toMatchObject({ ok: true, count: 1 });
    expect(await send('.duplicate', 'css')).toMatchObject({ ok: true, count: 2, visible: 1 });
    expect(await send('#missing', 'css')).toMatchObject({ ok: false, count: 0 });
    expect(await send('[', 'css')).toMatchObject({ ok: false, count: 0 });
    expect(await send('body', 'css')).toMatchObject({ ok: true, count: 1 });
    expect(await send('//body', 'xpath')).toMatchObject({ ok: true, count: 1 });
    expect(await send('#frame-target', 'css')).toMatchObject({ ok: true, count: 1 });
    expect(await send('#shadow-frame-target', 'css')).toMatchObject({ ok: true, count: 1 });
    expect(await send("//*[local-name()='circle' and @id='svg.dot']", 'xpath')).toMatchObject({ ok: true, count: 1 });
    expect(await send("page.frameLocator('iframe').locator('button')", 'playwright')).toMatchObject({ ok: false, count: 0 });
    expect(await send("page.frameLocator('#pact').frameLocator('#inner-frame').locator('#frame-target')", 'playwright')).toMatchObject({ ok: true, count: 1 });

    await page.bringToFront();
    await panel.evaluate(async (url) => {
      const tab = (await chrome.tabs.query({})).find((item) => item.url === url);
      await chrome.tabs.sendMessage(tab.id, { type: 'DI_START' }, { frameId: 0 });
    }, url);
    await page.locator('#shadow\\:target').click({ force: true });
    await expect(panel.locator('#di-css')).toContainText('#shadow');

    const start = (continuous = false) => panel.evaluate(async ({ url, continuous }) => {
      const tab = (await chrome.tabs.query({})).find((item) => item.url === url);
      await chrome.tabs.sendMessage(tab.id, { type: 'DI_START', continuous });
    }, { url, continuous });
    const last = () => panel.evaluate(async (url) => {
      const tab = (await chrome.tabs.query({})).find((item) => item.url === url);
      return (await chrome.runtime.sendMessage({ type: 'DI_GET_LAST', tabId: tab.id })).payload;
    }, url);
    await start();
    await page.frameLocator('#pact').frameLocator('#inner-frame').locator('#pizza').click();
    await expect.poll(async () => (await last())?.element?.id).toBe('pizza');
    expect(await last()).toMatchObject({ frame: { depth: 2 }, shadow: { inShadow: true } });
    await expect(page.locator('#di-picker-overlay')).toHaveCount(0);
    await page.locator('#heading').hover();
    await page.locator('#heading').click();
    await page.waitForTimeout(300);
    expect((await last()).element.id).toBe('pizza');

    await start(true);
    await page.frameLocator('#pact').frameLocator('#inner-frame').locator('#pizza').click();
    await expect.poll(async () => (await last())?.element?.id).toBe('pizza');
    await page.locator('#heading').click();
    await expect.poll(async () => (await last())?.element?.id).toBe('heading');

    await start();
    await page.locator('#jest').click();
    await expect.poll(async () => (await last())?.element?.id).toBe('jest');
    expect((await last()).shadow.inShadow).toBe(false);
    expect((await last()).insights.closed).toBe(true);
    await expect(panel.locator('#di-boundary-warning')).toContainText('Closed shadow root');

    const showSuggestions = () => panel.evaluate(() => {
      const input = document.getElementById('di-input');
      input.focus();
      input.value = '//*[@';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await showSuggestions();
    await expect(panel.locator('#di-suggestions')).toBeVisible();
    await expect(panel.locator('#di-suggestions')).toContainText('jest');
    await expect(panel.locator('#di-suggestions')).toContainText('data-testid');
    const suggestions = await panel.locator('#di-suggestions [role="option"]').allTextContents();
    expect(suggestions.some((text) => /^@id(?:=|$)/.test(text) && /jest/.test(text))).toBe(true);
    expect(suggestions.some((text) => /^@id(?:=|$)/.test(text) && !/jest/.test(text))).toBe(true);
    await panel.evaluate(() => {
      const input = document.getElementById('di-input');
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await expect(panel.locator('#di-input')).toHaveValue("//*[@id='jest']");
    await expect(panel.locator('#di-suggestions')).toBeHidden();

    const other = await context.newPage();
    await other.goto(`${url}?other`);
    await expect(panel.locator('#di-empty')).toBeVisible();
    await showSuggestions();
    await expect(panel.locator('#di-suggestions')).not.toContainText('jest');
    await other.evaluate(() => { document.body.innerHTML = '<button id="other-pick">Other</button>'; });
    await panel.evaluate(async (otherUrl) => {
      const tab = (await chrome.tabs.query({})).find((item) => item.url === otherUrl);
      await chrome.tabs.sendMessage(tab.id, { type: 'DI_START' });
    }, `${url}?other`);
    await other.locator('#other-pick').click();
    await expect(panel.locator('#di-css')).toContainText('#other-pick');
    await showSuggestions();
    await expect(panel.locator('#di-suggestions')).toContainText('other-pick');
    await expect(panel.locator('#di-suggestions')).not.toContainText('jest');
    await page.bringToFront();
    await other.bringToFront();
    await page.bringToFront();
    await expect(panel.locator('#di-css')).toContainText('#jest');
    await showSuggestions();
    await expect(panel.locator('#di-suggestions')).toContainText('jest');
    await expect(panel.locator('#di-suggestions')).not.toContainText('other-pick');
    await other.close();
    await page.reload();
    await expect(panel.locator('#di-empty')).toBeVisible();
    await showSuggestions();
    await expect(panel.locator('#di-suggestions')).not.toContainText('jest');
    await expect.poll(async () => {
      try { return (await send('#frame-target', 'css')).count; } catch { return -1; }
    }).toBe(0);
    expect(await send('body', 'css')).toMatchObject({ ok: true, count: 1 });
  } finally {
    if (context) await context.close();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
