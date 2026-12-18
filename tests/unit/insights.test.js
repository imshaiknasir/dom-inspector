'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { ROOT, launchBrowser, openFixture } = require('../helpers/harness');

let browser;
let page;
before(async () => {
  browser = await launchBrowser();
  page = await openFixture(browser, 'fixture.html');
  await page.evaluate(() => {
    globalThis.chrome = { storage: { onChanged: { addListener() {} }, local: { get: async () => ({}) } } };
  });
  await page.addScriptTag({ path: path.join(ROOT, 'src/content/insights.js') });
});
after(async () => { if (browser) await browser.close(); });

test('insights: state annotations match Playwright ARIA snapshots', async () => {
  await page.evaluate(() => {
    const host = document.createElement('div');
    host.id = 'snapshot-state-fixture';
    host.innerHTML = '<input type="checkbox" aria-label="Native" checked>' +
      '<div role="checkbox" aria-label="Custom" aria-checked="true">Custom</div>' +
      '<button aria-expanded="true">Menu</button>' +
      '<button aria-pressed="true">Bold</button>';
    document.body.append(host);
  });
  for (const [selector, state] of [
    ['input[aria-label="Native"]', '[checked]'],
    ['[aria-label="Custom"]', '[checked]'],
    ['button[aria-expanded]', '[expanded]'],
    ['button[aria-pressed]', '[pressed]']
  ]) {
    const locator = page.locator('#snapshot-state-fixture ' + selector);
    const yaml = await locator.evaluate(el => DI.insights(el).yaml);
    assert.ok(yaml.includes(state), yaml);
    // DI emits the whole YAML scalar quoted; Playwright emits the same scalar
    // unquoted. Decode DI's scalar before comparing the snapshot text.
    assert.ok(yaml.startsWith('- '), yaml);
    assert.equal(JSON.parse(yaml.slice(2)), (await locator.ariaSnapshot()).slice(2));
  }
});

test('insights: false and mixed states are not claimed true', async () => {
  const snapshots = await page.evaluate(() => {
    const host = document.createElement('div');
    host.innerHTML = '<input type="checkbox" aria-label="Off">' +
      '<div role="checkbox" aria-label="Mixed" aria-checked="mixed">Mixed</div>' +
      '<button aria-expanded="false" aria-pressed="false">Off</button>';
    document.body.append(host);
    try { return Array.from(host.children, el => DI.insights(el).yaml); }
    finally { host.remove(); }
  });
  assert.ok(snapshots.every(yaml => !/\[(checked|expanded|pressed)\]/.test(yaml)));
});

test('insights: mixed and disabled states match Playwright', async () => {
  await page.evaluate(() => {
    const host = document.createElement('div');
    host.id = 'additional-state-fixture';
    host.innerHTML = '<input type="checkbox" aria-label="Indeterminate" disabled>' +
      '<div role="checkbox" aria-checked="mixed">Mixed</div>' +
      '<button aria-pressed="mixed">Mixed button</button>' +
      '<div aria-disabled="true"><button>Inherited</button><button aria-disabled="false">Override</button></div>';
    document.body.append(host);
    host.querySelector('input').indeterminate = true;
  });
  for (const locator of await page.locator('#additional-state-fixture input, #additional-state-fixture [role], #additional-state-fixture button').all()) {
    const yaml = await locator.evaluate(el => DI.insights(el).yaml);
    assert.equal(JSON.parse(yaml.slice(2)), (await locator.ariaSnapshot()).slice(2));
  }
});
