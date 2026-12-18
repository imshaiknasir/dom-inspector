'use strict';
const { test, expect } = require('@playwright/test');
const { chromium } = require('playwright-core');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..');
let server, context, panel, page, tabId, profile, url;
const send = (message, options = { frameId: 0 }) => panel.evaluate(({ tabId, message, options }) => chrome.tabs.sendMessage(tabId, message, options), { tabId, message, options });
const check = async (selector, count) => expect(await send({ type: 'DI_TEST', locatorType: 'css', value: selector })).toMatchObject({ ok: count > 0, count });
const pick = async (locator, id, tag) => {
  await panel.evaluate(tabId => chrome.storage.session.remove(`di:lastPick:${tabId}`), tabId);
  await page.bringToFront();
  expect(await send({ type: 'DI_START' }, {})).toMatchObject({ ok: true });
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  expect(box).toBeTruthy();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect.poll(() => panel.evaluate(async tabId => (await chrome.storage.session.get(`di:lastPick:${tabId}`))[`di:lastPick:${tabId}`]?.payload?.element?.id, tabId), { timeout: 10000 }).toBe(id);
  if (tag) {
    const selected = await panel.evaluate(async id => (await chrome.storage.session.get('di:lastPick:' + id))['di:lastPick:' + id].payload, tabId);
    expect(selected.element.tag).toBe(tag);
    expect((await send({type:'DI_TEST', locatorType:'css', value:selected.css.best.selector, pickId:selected.pickId}))).toMatchObject({count:1,selection:'included'});
  }
};
test.beforeAll(async () => {
  const html = fs.readFileSync(path.join(root, 'tests/lab/index.html'));
  server = http.createServer((req, res) => { if (req.url === '/favicon.ico') { res.writeHead(204); return res.end(); } res.writeHead(200, { 'content-type': 'text/html' }); res.end(html); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${server.address().port}/`;
  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'di-lab-'));
  context = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, chromiumSandbox: true, args: [`--disable-extensions-except=${root}`, `--load-extension=${root}`, '--no-first-run', '--no-default-browser-check', '--disable-dev-shm-usage'] });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  panel = await context.newPage();
  await panel.goto(`chrome-extension://${new URL(worker.url()).host}/src/panel/panel.html`);
  page = await context.newPage(); await page.goto(url);
  tabId = await panel.evaluate(async url => (await chrome.tabs.query({})).find(tab => tab.url === url)?.id, url);
  expect(tabId).toBeDefined();
  await expect.poll(async () => { try { return (await send({ type: 'DI_PING' })).ok; } catch { return false; } }).toBe(true);
});
// Each scenario may replace nodes, edit IDs or leave a picker overlay.
// Reload the fixture before the next scenario, including filtered reruns.
test.beforeEach(async () => {
  await page.goto(url);
  await page.bringToFront();
  await expect(page.locator('#customer-email')).toHaveCount(1);
  await expect.poll(async () => {
    try { return (await send({type: 'DI_PING'})).ok; } catch { return false; }
  }).toBe(true);
});
test.afterAll(async () => { if (context) await context.close(); if (server) await new Promise(resolve => server.close(resolve)); if (profile) fs.rmSync(profile, { recursive: true, force: true }); });
test('lab targets: picker identity and tester counts across nine cases', async () => {
  await pick(page.locator('#customer-email'), 'customer-email'); await check('#customer-email', 1); await check('[data-testid="save-profile"]', 1);
  await pick(page.locator('[data-record="beta"] button'), '', 'button'); await check('#duplicate-actions button', 2); await check('[data-record="beta"] button', 1);
  await pick(page.locator('#icon-save svg'), '', 'path'); await check('#icon-save svg', 1); await check('#icon-save path', 1);
  await check('#frame-lab', 1);
  const frame = page.frameLocator('#frame-lab'); await expect(frame.locator('#shadow-host').locator('#shadow-action')).toHaveCount(1);
  await check('#shadow-action', 1);
  await pick(frame.locator('#shadow-action'), 'shadow-action');
  await pick(page.locator('#closed-host'), 'closed-host'); await check('#closed-host', 1); expect(await page.locator('#closed-host').evaluate(el => el.shadowRoot)).toBeNull();
  await page.locator('#show-toast').click(); await check('#transient-toast', 1); await expect(page.locator('#transient-toast')).toHaveCount(0, { timeout: 8000 }); await check('#transient-toast', 0);
  await check('#spa-panel', 0); await page.locator('#spa-toggle').click(); await check('#spa-panel', 1); await pick(page.locator('#spa-action'), 'spa-action'); await page.locator('#spa-toggle').click(); await check('#spa-panel', 0);
  await pick(page.locator('#quoted-target'), 'quoted-target'); await check(`[data-testid="quote'and\\"double"]`, 1);
  await pick(page.locator('[id="order:row.1"]'), 'order:row.1'); await check('#order\\:row\\.1', 1);
});

test('lab page scan exports real structural locators and batch conversion verifies alternatives', async () => {
  await panel.evaluate(() => document.getElementById('di-pom-scan').click());
  await expect(panel.locator('#di-pom-scan-status')).toContainText('Added 10 fields');
  const code = await panel.locator('#di-pom-output').inputValue();
  expect(code).not.toContain('alex@example.test');
  const paths = [...code.matchAll(/page\.locator\(("[^"]+")\)/g)].map(match => JSON.parse(match[1]));
  expect(paths).toHaveLength(10);
  const controls = page.locator('input,select,button');
  for (const [index, path] of paths.entries()) {
    const resolved = page.locator(path);
    await expect(resolved).toHaveCount(1);
    expect(await resolved.evaluate((node, expected) => node === expected, await controls.nth(index).elementHandle())).toBe(true);
  }
  await panel.evaluate(() => {
    document.getElementById('studio-batch').value = [
      'By.id("customer-email")', 'By.xpath("//button")', '@FindBy(css = "#quoted-target")',
      'driver.findElement(By.xpath("//h1"))', '#missing', 'By.id(dynamic)'
    ].join('\n');
    document.getElementById('studio-batch-convert').click();
  });
  const rows = panel.locator('#studio-batch-results li');
  await expect(rows).toHaveCount(6);
  await expect(rows.nth(0)).toContainText('1 match');
  await expect(rows.nth(0)).toContainText('Alternative');
  await expect(rows.nth(1)).toContainText('8 matches');
  await expect(rows.nth(1)).not.toContainText('Alternative');
  await expect(rows.nth(2)).toContainText('1 match');
  await expect(rows.nth(3)).toContainText('1 match');
  await expect(rows.nth(4)).toContainText('0 matches');
  await expect(rows.nth(5)).not.toContainText('page.locator');
  await page.reload();
  await page.locator('#customer-email').evaluate(el => { el.id = 'different-field'; });
  await panel.evaluate(() => document.getElementById('di-pom-scan').click());
  await expect(panel.locator('#di-pom-scan-status')).toContainText('10 already recorded');
  await expect(panel.locator('#di-pom-scan-status')).toContainText('different controls');
  await expect(rows).toHaveCount(0);
  await expect(panel.locator('#studio-batch')).toHaveValue('');
});

test('page object XLSX download contains the scanned locator rows as text', async () => {
  await panel.evaluate(() => {
    document.getElementById('di-pom-clear').click();
    document.getElementById('di-pom-scan').click();
  });
  await expect(panel.locator('#di-pom-scan-status')).toContainText('Added 10 fields');
  const preview = await panel.locator('#di-pom-output').inputValue();
  const download = panel.waitForEvent('download');
  await panel.evaluate(() => document.getElementById('di-pom-export-xlsx').click());
  const file = await download;
  expect(file.suggestedFilename()).toBe('page-objects.xlsx');
  const output = execFileSync('python3', ['-c', `
import json, sys, zipfile, xml.etree.ElementTree as ET
with zipfile.ZipFile(sys.argv[1]) as z:
    assert z.testzip() is None
    for name in z.namelist(): ET.fromstring(z.read(name))
    ns = {'s': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
    root = ET.fromstring(z.read('xl/worksheets/sheet1.xml'))
    assert not root.findall('.//s:f', ns)
    rows = []
    for row in root.findall('.//s:row', ns):
        cells = row.findall('s:c', ns)
        assert all(c.attrib.get('t') == 'inlineStr' for c in cells)
        rows.append([c.find('s:is/s:t', ns).text or '' for c in cells])
    print(json.dumps(rows))
`, await file.path()], { encoding: 'utf8' });
  const rows = JSON.parse(output);
  expect(rows[0]).toEqual(['Name', 'Playwright locator']);
  expect(rows).toHaveLength(11);
  for (const [name, locator] of rows.slice(1)) {
    expect(preview).toContain(`this.${name} = ${locator};`);
  }
  expect(output).not.toContain('alex@example.test');
  expect(output).not.toContain(url);
});

test('duplicate control pick resolves Beta and its ARIA assertion works in Playwright', async () => {
  const beta = page.locator('[data-record="beta"] button');
  await pick(beta, '');
  const payload = await panel.evaluate(async id => (await chrome.storage.session.get('di:lastPick:' + id))['di:lastPick:' + id].payload, tabId);
  const first = payload.playwright[0];
  expect(first.count).toBe(1);
  const locator = first.selector.match(/^page\.locator\('([^']+)'\)$/);
  expect(locator).toBeTruthy();
  const actual = page.locator(locator[1]);
  await expect(actual).toHaveCount(1);
  expect(await actual.evaluate(node => node.closest('[data-record]').dataset.record)).toBe('beta');
  await expect(actual).toMatchAriaSnapshot(payload.insights.yaml);
});

test('quick-add and typed page object export use the picked field without typing into it', async () => {
  await pick(page.locator('#customer-email'), 'customer-email');
  await expect(panel.locator('#di-html')).toHaveValue(/customer-email/);
  await panel.evaluate(() => {
    document.getElementById('studio-value').value = 'new@example.test';
    const select = document.querySelector('#di-pw select[aria-label="Add Playwright step"]');
    select.value = 'fill';
    select.dispatchEvent(new Event('change'));
    const name = document.getElementById('di-pom-class');
    name.value = 'ProfilePage';
    const language = document.getElementById('di-pom-language');
    language.value = 'typescript';
    language.dispatchEvent(new Event('change'));
    document.getElementById('di-pom-add').click();
  });
  await expect(panel.locator('#studio-code')).toHaveValue(/Email address.*fill\("new@example.test"\)/);
  await expect(page.locator('#customer-email')).toHaveValue('alex@example.test');
  const preview = await panel.locator('#di-pom-output').inputValue();
  expect(preview).toContain('export class ProfilePage');
  expect(preview).toContain('readonly customerEmail: Locator');
  const download = panel.waitForEvent('download');
  await panel.evaluate(() => document.getElementById('di-pom-export').click());
  const file = await download;
  expect(file.suggestedFilename()).toBe('page-objects.ts');
  expect(fs.readFileSync(await file.path(), 'utf8')).toBe(preview);
});

test('within resolves both row controls in the tester and cannot trigger an action', async () => {
  const expression = "page.locator('button').first().within(page.locator('#duplicate-actions .row'))";
  const real = page.locator('button').first().within(page.locator('#duplicate-actions .row'));
  expect(await real.evaluateAll(nodes => nodes.map(e => e.parentElement.dataset.record))).toEqual(['alpha','beta']);
  expect(await send({type:'DI_TEST', locatorType:'playwright', value:expression, highlight:true})).toMatchObject({count:2});
  expect(await page.locator('#duplicate-actions button').evaluateAll(nodes => nodes.map(e => !!e.style.outline))).toEqual([true,true]);
  await page.evaluate(() => {
    window.actionCount = 0;
    document.addEventListener('click', () => window.actionCount++);
  });
  await panel.evaluate(value => {
    document.getElementById('di-input').value = value + '.first()';
    document.getElementById('di-click').click();
  },expression);
  await expect(panel.locator('#di-click')).toBeEnabled();
  await expect(panel.locator('#di-result')).toContainText('Unsupported action locator. Use within() only in the tester.');
  expect(await page.evaluate(() => window.actionCount)).toBe(0);
});

test('top-page scan is bounded and never exports field contents or hidden inputs', async () => {
  await page.evaluate(() => {
    document.body.innerHTML = '<input type="hidden" id="private-field" value="fixture-secret"><input type="password" value="fixture-secret"><button hidden>hidden</button>' +
      '<button>not-a-field-name</button>'.repeat(110);
  });
  const result = await send({type:'DI_SCAN_POM'});
  expect(result.truncated).toBe(true);
  expect(result.skipped).toBe(1);
  expect(result.entries).toHaveLength(99);
  expect(JSON.stringify(result)).not.toMatch(/fixture-secret|private-field|not-a-field-name/);
});

test('opt-in recorder scan reaches open roots inside frames and skips inaccessible frames', async () => {
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<iframe hidden srcdoc="<button id=hiddenChild>Hidden</button>"></iframe><iframe sandbox srcdoc="<button id=opaqueChild>Opaque</button>"></iframe>');
  });
  const frame = page.frameLocator('#frame-lab');
  await expect(frame.locator('#shadow-action')).toBeVisible();
  await expect(page.frameLocator('iframe[sandbox]').locator('#opaqueChild')).toBeVisible();
  await panel.evaluate(() => {
    document.getElementById('di-pom-clear').click();
    document.getElementById('di-pom-deep').checked = true;
    document.getElementById('di-pom-scan').click();
  });
  await expect(panel.locator('#di-pom-scan-status')).toContainText('Skipped 2 hidden');
  const code = await panel.locator('#di-pom-output').inputValue();
  expect(code).toContain('page.frameLocator("#frame-lab").locator("#shadow-action")');
  expect(code).not.toMatch(/hiddenChild|opaqueChild/);
  await expect(frame.locator('#shadow-action')).toHaveText('Shadow action');
});

test('scan falls back to host scope for duplicate shadow IDs and bounds discovery', async () => {
  await page.evaluate(() => {
    document.body.innerHTML = '<div id="east"></div><div id="west"></div>';
    for (const host of document.body.children) host.attachShadow({mode:'open'}).innerHTML = '<button id="duplicate">Choose</button>';
  });
  const scan = () => send({type:'DI_SCAN_POM', includeNested:true});
  const {entries} = await scan();
  expect(entries.map(item => item.code)).toEqual(['east','west'].map(id => `page.locator("#${id}").locator("button")`));
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<i></i>'.repeat(15001)));
  expect(await scan()).toMatchObject({entries:[], budgetExceeded:true});
});
