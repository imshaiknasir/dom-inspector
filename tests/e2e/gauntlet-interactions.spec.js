'use strict';
const { test, expect } = require('@playwright/test');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const directory = path.resolve(__dirname, '../gauntlet');
const allowed = new Set(['index.html', 'bench.js', 'adversarial.js', 'bench.css', 'native.js', 'tables.js', 'widgets.js', 'dynamic.js', 'interactions.js', 'boundaries.js', 'boundaries-frame.html', 'boundaries-inner.html']);
let server, base;
test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    const name = req.url === '/' ? 'index.html' : req.url.slice(1);
    if (!allowed.has(name)) { res.writeHead(404); return res.end(); }
    try {
      const content = fs.readFileSync(path.join(directory, name));
      res.writeHead(200, { 'content-type': name.endsWith('.js') ? 'text/javascript; charset=utf-8' : name.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/html; charset=utf-8' });
      res.end(content);
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.afterAll(async () => { if (server) await new Promise(resolve => server.close(resolve)); });
test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => {
    const url = route.request().url();
    return url.startsWith(base + '/') || url.startsWith('data:') || url.startsWith('blob:') ? route.continue() : route.abort();
  });
  await page.goto(base + '/');
  await page.evaluate(() => window.fixtureReady);
});
async function verifyCases(page, names) {
  const failures = await page.evaluate(names => names.flatMap(name => {
    const item = window.cases.find(c => c.name === name);
    if (!item || typeof item.targets !== 'function') return [name + ': missing case or target function'];
    const expected = item.targets();
    const actual = [...document.querySelectorAll(item.selector)];
    return expected.length !== actual.length || expected.some((node, i) => !node.isConnected || node !== actual[i]) ? [name + ': selector differs from oracle'] : [];
  }), names);
  expect(failures).toEqual([]);
}
test('native form controls update and reset locally', async ({ page }) => {
  await page.locator('#native-number').fill('7');
  await expect(page.locator('#native-output')).toHaveText('7');
  await page.locator('#native-check-b').check();
  await page.locator('#native-select').selectOption('basic');
  await page.locator('#native-reset').click();
  await expect(page.locator('#native-number')).toHaveValue('3');
  await expect(page.locator('#native-check-b')).not.toBeChecked();
  await expect(page.locator('#native-select')).toHaveValue('pro');
});
test('table reorders, recycles rows and preserves edit and selection by key', async ({ page }) => {
  const original = await page.locator('#tables-grid tbody tr').nth(1).getAttribute('data-row-key');
  expect(original).toBe('r02');
  const oldRow = await page.locator('[data-row-key="r02"]').elementHandle();
  await page.locator('[data-row-key="r02"] input').check();
  expect(await oldRow.evaluate(node => node.isConnected)).toBe(false);
  await page.locator('#tables-reorder').click();
  await expect(page.locator('[data-row-key="r02"]')).toHaveCount(0);
  for (let i = 0; i < 4; i++) await page.locator('#tables-next').click();
  const row = page.locator('[data-row-key="r02"]');
  await expect(row.locator('input')).toBeChecked();
  await row.locator('[data-action="edit"]').click();
  await row.locator('input[aria-label="Name for r02"]').fill('Updated member');
  await row.getByRole('button', { name: 'Save' }).click();
  await expect(row.locator('[data-column="member"]')).toHaveText('Updated member');
  await page.locator('#tables-columns').click();
  await expect(page.locator('#tables-grid [data-column="team"]')).toHaveCount(0);
  await verifyCases(page, ['tables second member edit', 'tables second member checkbox', 'tables visible rows', 'tables team cells']);
  await page.locator('#tables-filter').fill('Updated member');
  await expect(page.locator('#tables-grid tbody tr')).toHaveCount(1);
  await verifyCases(page, ['tables second member edit', 'tables visible rows', 'tables repeated edit buttons']);
});
test('widgets support keyboard selection and menu actions', async ({ page }) => {
  const city = page.locator('#widgets-city');
  await city.fill('Paris'); await city.press('ArrowDown'); await city.press('Enter');
  await expect(city).toHaveValue('Paris'); await expect(city).toHaveAttribute('aria-expanded', 'false');
  await page.locator('#widgets-tab-overview').focus(); await page.locator('#widgets-tab-overview').press('ArrowRight');
  await expect(page.locator('#widgets-panel-history')).toBeVisible();
  await page.locator('#widgets-menu-button').click(); await page.locator('#widgets-menu-copy').click();
  await expect(page.locator('#widgets-action-output')).toHaveText('Copy');
  await page.locator('#widgets-switch').click(); await expect(page.locator('#widgets-switch')).toHaveAttribute('aria-checked', 'true');
  await verifyCases(page, ['Selected detail tab', 'Notification switch', 'City combobox']);
});
test('dynamic replacements, dialog and racing results track current nodes', async ({ page }) => {
  const old = await page.locator('#dynamic-same-id').elementHandle();
  await page.locator('#dynamic-replace').click();
  expect(await old.evaluate(node => node.isConnected)).toBe(false);
  await page.locator('#dynamic-details').click(); await expect(page.locator('#dynamic-view')).toContainText('Details');
  await page.locator('#dynamic-open-dialog').click(); await expect(page.locator('#dynamic-dialog')).toBeVisible();
  await verifyCases(page, ['Dynamic: same ID replacement', 'Dynamic: dialog confirm', 'Dynamic: current view save']);
  await page.locator('#dynamic-dialog [data-action="confirm"]').click();
  await expect(page.locator('#dynamic-dialog')).toHaveCount(0);
  await page.locator('#dynamic-slow').click(); await page.locator('#dynamic-fast').click();
  await expect(page.locator('#dynamic-loaded')).toHaveAttribute('data-result', 'fast');
  await page.waitForTimeout(1500);
  await expect(page.locator('#dynamic-loaded')).toHaveAttribute('data-result', 'fast');
  await verifyCases(page, ['Dynamic: delayed result', 'Dynamic: dialog']);
});
test('drag, editable content and pointer canvas update state', async ({ page }) => {
  await page.locator('#interactions-token').dragTo(page.locator('#interactions-destination'));
  await expect(page.locator('#interactions-destination #interactions-token')).toHaveCount(1);
  await page.locator('#interactions-editor').fill('Edited synthetic text');
  await expect(page.locator('#interactions-edit-status')).toHaveText('Edited');
  await page.locator('#interactions-canvas').click({ position: { x: 10, y: 10 } });
  await expect(page.locator('#interactions-pointer-status')).toContainText('Drawing with');
  await page.locator('#interactions-canvas-clear').click();
  await expect(page.locator('#interactions-pointer-status')).toHaveText('Drawing cleared');
});

test('all gauntlet queries agree with Playwright and the loaded extension on exact node sets', async ({ playwright }) => {
  const root = path.resolve(directory, '../..');
  const context = await playwright.chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, chromiumSandbox: true,
    args: [`--disable-extensions-except=${root}`, `--load-extension=${root}`]
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const fixture = await context.newPage();
    await fixture.goto(base + '/');
    await fixture.evaluate(() => window.fixtureReady);
    const entries = await fixture.evaluate(() => window.cases.map(({name, selector, frames, targets}, i) =>
      ({i, name, selector, frames, count: targets().length})));
    expect(entries).toHaveLength(100);
    expect(entries.filter(entry => !entry.count)).toHaveLength(7);
    const tabId = await worker.evaluate(async url => (await chrome.tabs.query({})).find(tab => tab.url === url).id, base + '/');
    async function verify({i, selector, name, frames}, count) {
      let scope = fixture, expr = 'page';
      for (const frame of frames) {
        scope = scope.frameLocator(frame);
        expr += '.frameLocator(' + JSON.stringify(frame) + ')';
      }
      // A main-world property identifies real Playwright matches across same-origin
      // frames without altering attributes, accessible names or selector results.
      const actual = await scope.locator(selector).evaluateAll((nodes, i) => {
        nodes.forEach(n => { n.gauntletMatch = i; });
        return nodes.length;
      }, i);
      expect(actual, name).toBe(count);
      const value = frames.length ? expr + '.locator(' + JSON.stringify(selector) + ')' : selector;
      const result = await worker.evaluate(({tabId, value}) => chrome.tabs.sendMessage(tabId,
        {type:'DI_TEST', locatorType:'auto', value, highlight:true}, {frameId:0}), {tabId, value});
      expect(result.count, name).toBe(count);
      const check = await fixture.evaluate(i => {
        const refs = window.cases[i].targets();
        const highlighted = [];
        function visit(root) {
          for (const el of root.querySelectorAll('*')) {
            if (el.style?.outline?.includes('rgb(255, 90, 31)')) highlighted.push(el);
            if (el.shadowRoot) visit(el.shadowRoot);
            if (el.localName === 'iframe' && el.contentDocument) visit(el.contentDocument);
          }
        }
        visit(document);
        return { count: refs.length, marked: highlighted.length, same: refs.every(n =>
          n.isConnected && n.gauntletMatch === i && highlighted.includes(n)) };
      }, i);
      expect(check, name).toEqual({count, marked: count, same:true});
    }
    for (const item of entries) await verify(item, item.count);
    const active = async name => verify(entries.find(e => e.name === name), 1);
    await fixture.locator('#dynamic-flash').click();
    await active('Dynamic: transient control');
    await fixture.locator('#dynamic-open-dialog').click();
    await active('Dynamic: dialog');
    await active('Dynamic: dialog confirm');
    await fixture.locator('#dynamic-close-dialog').click();
    await fixture.locator('#dynamic-open-popover').click();
    await active('Dynamic: portal popover');
    await active('Dynamic: popover action');
    await fixture.locator('#dynamic-fast').click();
    await fixture.locator('#dynamic-loaded').waitFor();
    await active('Dynamic: delayed result');
    await fixture.locator('#interactions-token').press('Enter');
    await active('Interactions: token in destination');
    // Blur would remove the list and shift the switch away from the pointer.
    await fixture.locator('#widgets-city').focus();
    await expect(fixture.locator('#widgets-city-list')).toBeVisible();
    const pick = async (id, continuous = false, resume = false) => {
      if (!resume) await worker.evaluate(({tabId, continuous}) => chrome.tabs.sendMessage(tabId, {type:'DI_START', continuous}), {tabId, continuous});
      const control = fixture.locator('#' + id);
      await control.scrollIntoViewIfNeeded();
      const box = await control.boundingBox();
      await fixture.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect.poll(() => worker.evaluate(async tab => {
        const key = 'di:lastPick:' + tab;
        return (await chrome.storage.session.get(key))[key]?.payload?.element?.id;
      }, tabId)).toBe(id);
    };
    await pick('widgets-switch');
    await expect(fixture.locator('#widgets-city')).toBeFocused();
    await expect(fixture.locator('#widgets-switch')).toHaveAttribute('aria-checked', 'false');
    await pick('widgets-city-option-1');
    await expect(fixture.locator('#widgets-city')).toHaveValue('');
    await fixture.locator('#widgets-city-option-1').click();
    await expect(fixture.locator('#widgets-city')).toHaveValue('Paris');
    await pick('native-disabled');
    const picking = async () => (await worker.evaluate(tab => chrome.tabs.sendMessage(tab, {type:'DI_PING'}, {frameId:0}), tabId)).picking;
    expect(await picking()).toBe(false);
    await pick('native-disabled-group', true);
    expect(await picking()).toBe(true);
    await pick('native-check-b', true, true);
    await expect(fixture.locator('#native-check-b')).not.toBeChecked();
    await fixture.keyboard.press('Escape');
    await expect.poll(picking).toBe(false);
  } finally {
    await context.close();
  }
});
