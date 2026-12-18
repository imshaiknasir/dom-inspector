'use strict';

const { test, expect } = require('@playwright/test');
const { chromium } = require('playwright-core');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const { html, verifyMatrix } = require('./locator-matrix');
const root = path.resolve(__dirname, '../..');

test('packaged extension loads and preserves settings across browser restart', async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'di-package-'));
  const unpacked = path.join(temp, 'extension');
  const profile = path.join(temp, 'profile');
  let context, server;
  try {
    const version = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8')).version;
    const archive = process.env.DI_REVIEW_ZIP || path.join(root, 'dist', `dom-inspector-${version}.zip`);
    if (!process.env.DI_REVIEW_ZIP) execFileSync(process.execPath, ['scripts/package-extension.js'], { cwd: root });
    fs.mkdirSync(unpacked);
    execFileSync('unzip', ['-q', archive, '-d', unpacked]);
    server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(html); });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${server.address().port}/`;
    const launch = () => chromium.launchPersistentContext(profile, {
      channel: 'chromium', headless: true, chromiumSandbox: true,
      args: [`--disable-extensions-except=${unpacked}`, `--load-extension=${unpacked}`, '--disable-dev-shm-usage']
    });
    context = await launch();
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const id = new URL(worker.url()).host;
    const panel = await context.newPage();
    const errors = [];
    panel.on('pageerror', error => errors.push(error.message));
    await panel.goto(`chrome-extension://${id}/src/panel/panel.html`);
    await expect(panel.locator('h1')).toHaveText('DOM Inspector');
    await expect(panel.locator('#di-continuous')).not.toBeChecked();
    await panel.locator('#di-continuous').check();
    await expect.poll(() => panel.evaluate(async () => (await chrome.storage.local.get('di:panel:settings'))['di:panel:settings']?.continuous)).toBe(true);
    const fixture = await context.newPage();
    await fixture.goto(url);
    await expect.poll(() => panel.evaluate(async url => {
      const tab = (await chrome.tabs.query({})).find(item => item.url === url);
      if (!tab) return null;
      try { return await chrome.tabs.sendMessage(tab.id, { type: 'DI_TEST', locatorType: 'xpath', value: '//h1', highlight: false }); }
      catch (_) { return null; }
    }, url)).toMatchObject({ ok: true, type: 'xpath', count: 1 });
    await verifyMatrix(panel, fixture);
    await panel.evaluate(async () => {
      await chrome.storage.local.set({ 'di:preferences': { sessionHistory: true } });
      await chrome.storage.session.set({
        'di:panel:history': [{ type: 'css', value: '#example', count: 1, at: Date.now() }],
        'di:panel:focus:99999999': { target: 'tester', at: Date.now() }
      });
    });
    expect(errors).toEqual([]);
    await context.close(); context = null;
    context = await launch();
    const nextWorker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    expect(new URL(nextWorker.url()).host).toBe(id);
    expect(await nextWorker.evaluate(() => chrome.storage.session.get([
      'di:panel:history', 'di:panel:focus:99999999'
    ]))).toEqual({});
    const reopened = await context.newPage();
    await reopened.goto(`chrome-extension://${id}/src/panel/panel.html`);
    await expect(reopened.locator('#di-continuous')).toBeChecked();
    await expect(reopened.locator('#di-pref-form [name="history"]')).toBeChecked();
  } finally {
    if (context) await context.close();
    if (server) await new Promise(resolve => server.close(resolve));
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
