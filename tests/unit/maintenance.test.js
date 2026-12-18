'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../../src/panel/maintenance.js');
const { extractXPaths, renderPOM } = globalThis.DIPanel;

test('extracts static quoted XPaths and counts occurrences', () => {
  const script = `page.locator("//button[@id='save']");\nBy.xpath("//button[@id='save']");\npage.locator('xpath=//a');\npage.locator(\`//div[\${dynamic}]\`);`;
  assert.deepEqual(extractXPaths(script), [
    { xpath: "//button[@id='save']", occurrences: 2 },
    { xpath: '//a', occurrences: 1 }
  ]);
});

test('generated page object safely quotes locators', () => {
  const output = renderPOM([{ name: 'save', xpath: `//button[@title="Save"]` }]);
  assert.match(output, /this\.save = page\.locator\("\/\/button\[@title=\\"Save\\"\]"\)/);
});

test('only safe generated locator chains can be included as code', () => {
  const safe = DIPanel.safeMaintenancePlaywright;
  assert.equal(safe(`page.frameLocator('#frame').locator('button').nth(0)`), 'page.frameLocator("#frame").locator("button").nth(0)');
  assert.equal(safe(`page.locator('x'); alert(1)`), null);
  assert.equal(safe('page.locator(`${attack}`)'), null);
});

test('recording requires unique locators, protects reserved names, and resets checks on navigation', async () => {
  const ids = ['di-pom-output', 'di-pom-count', 'di-pom-record', 'di-pom-add', 'di-pom-clear', 'di-pom-copy', 'di-pom-export', 'di-xpath-check', 'di-xpath-script', 'di-xpath-results'];
  const nodes = Object.fromEntries(ids.map(id => [id, {
    value: '', textContent: '', children: [], handlers: {},
    addEventListener(event, fn) { this.handlers[event] = fn; },
    setAttribute() {}, appendChild(child) { this.children.push(child); },
    replaceChildren() { this.children = []; this.textContent = ''; }
  }]));
  globalThis.document = { getElementById: id => nodes[id], createElement: () => ({ textContent: '' }) };
  let resolveCheck;
  const messages = [];
  const controller = DIPanel.initMaintenance({ getPayload: () => null, testXPath: () => new Promise(resolve => { resolveCheck = resolve; }), copyText() {}, toast: msg => messages.push(msg) });
  nodes['di-pom-record'].handlers.click();
  controller.onSelection({ frame: { depth: 1, crossOrigin: true }, element: { id: 'partial' }, playwright: [{ type: 'locator', selector: "page.frameLocator('#inner').locator('button')", count: 1 }] });
  assert.match(messages.pop(), /incomplete frame path/);
  assert.doesNotMatch(nodes['di-pom-output'].value, /partial/);
  controller.onSelection({ element: { id: 'page' }, xpath: { best: { xpath: '//a', count: 2 } } });
  assert.match(messages.pop(), /unique/);
  controller.onSelection({ element: { id: 'page' }, xpath: { best: { xpath: '//a', count: 1 } } });
  controller.onSelection({ element: { id: 'constructor' }, shadow: { inShadow: true }, playwright: [{ type: 'locator+shadow', selector: "page.locator('x-host').locator('button')", count: 1 }] });
  assert.match(nodes['di-pom-output'].value, /this\.page2/);
  assert.match(nodes['di-pom-output'].value, /this\.constructor2 = page\.locator\("x-host"\)/);
  nodes['di-xpath-script'].value = '"//a"';
  const pending = nodes['di-xpath-check'].handlers.click();
  controller.resetPage(); resolveCheck({ ok: true, count: 1 }); await pending;
  assert.equal(nodes['di-xpath-results'].children.length, 0);
  assert.equal(nodes['di-pom-record'].textContent, 'Start recording');
  delete globalThis.document;
});

test('bulk check reports zero matches separately from invalid expressions', async () => {
  const ids = ['di-pom-output', 'di-pom-count', 'di-pom-record', 'di-pom-add', 'di-pom-clear', 'di-pom-copy', 'di-pom-export', 'di-xpath-check', 'di-xpath-script', 'di-xpath-results'];
  const nodes = Object.fromEntries(ids.map(id => [id, { value: '', textContent: '', children: [], handlers: {}, addEventListener(e, f) { this.handlers[e] = f; }, setAttribute() {}, appendChild(c) { this.children.push(c); }, replaceChildren() { this.children = []; } }]));
  const createElement = () => ({ textContent: '', style: {}, children: [], handlers: {}, attributes: {},
    addEventListener(event, fn) { this.handlers[event] = fn; },
    setAttribute(key, value) { this.attributes[key] = value; },
    appendChild(child) { this.children.push(child); } });
  globalThis.document = { getElementById: id => nodes[id], createElement };
  const copied = [];
  DIPanel.initMaintenance({ getPayload() {}, testXPath: async value => value === '//a' ? { ok: false, count: 0 } : { ok: false, count: 0, error: 'Invalid XPath' }, copyText: (value) => copied.push(value), toast() {} });
  nodes['di-xpath-script'].value = '"//a" "//["';
  await nodes['di-xpath-check'].handlers.click();
  assert.match(nodes['di-xpath-results'].children[0].textContent, /0 page matches/);
  assert.match(nodes['di-xpath-results'].children[1].textContent, /invalid: Invalid XPath/);
  const [noMatch, invalid] = nodes['di-xpath-results'].children;
  assert.equal(noMatch.children[0].attributes['aria-label'], 'Copy XPath //a');
  noMatch.children[0].handlers.click();
  invalid.children[0].handlers.click();
  assert.deepEqual(copied, ['//a', '//[']);
  nodes['di-xpath-script'].handlers.input();
  assert.equal(nodes['di-xpath-results'].children.length, 0);
  delete globalThis.document;
});

test('batch healing unwraps script XPaths while preserving mixed raw locators', () => {
  const input = [
    'driver.findElement(By.xpath("//h1"))',
    'driver.find_element(By.XPATH, "//button[@id=\'save\']")',
    '#content',
    '//a[@href="/home"]',
    'page.locator("//h1")',
    'page.getByText("//h1")',
    'a[href="//h1"]',
    'const first = "//li", second = "//li";'
  ].join('\n');
  assert.deepEqual(DIPanel.parseHealInput(input), [
    '//h1', "//button[@id='save']", '#content', '//a[@href="/home"]',
    'page.locator("//h1")', 'page.getByText("//h1")', 'a[href="//h1"]', '//li', '//li'
  ]);
});

test('direct POM exports reserve the Page and object API and disambiguate normalized collisions', async () => {
  const names = ['page', 'save', 'constructor', '__proto__', 'then', 'prototype', 'toString', 'page2', 'save-button', 'saveButton'];
  const entries = names.map(name => ({ name, xpath: `//*[@id='${name}']` }));
  const source = renderPOM(entries);
  const { PageObjects } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
  const page = { locator: xpath => ({ xpath }) };
  const model = new PageObjects(page);
  assert.equal(model.page, page);
  assert.equal(model.constructor, PageObjects);
  assert.equal(Object.getPrototypeOf(model), PageObjects.prototype);
  assert.equal(typeof model.toString, 'function');
  assert.equal(model.then, undefined);
  assert.deepEqual(Object.values(model).slice(1).map(locator => locator.xpath), entries.map(entry => entry.xpath));
  assert.equal(model.page2.xpath, entries[0].xpath);
  assert.equal(model.save.xpath, entries[1].xpath);
});

test('POM CSV exports named locator columns, escapes quotes, and omits page URLs', () => {
  const entries = [
    { name: 'save-button', xpath: '//button[@title="Save, now"]', url: 'https://private.example/?token=secret' },
    { name: 'saveButton', code: `page.frameLocator('#frame').locator('button').nth(0)` }
  ];
  const csv = DIPanel.renderPOMCSV(entries);
  assert.equal(csv, '"Name","Playwright locator"\r\n' +
    '"saveButton","page.locator(""//button[@title=\\""Save, now\\""]"")"\r\n' +
    '"saveButton2","page.frameLocator(""#frame"").locator(""button"").nth(0)"\r\n');
  assert.doesNotMatch(csv, /private|secret/);
});

test('direct POM exports reject executable locator code', () => {
  const entries = [{ name: '=cmd', code: 'page.locator("x"); alert(1)', xpath: '//safe' }];
  assert.doesNotMatch(renderPOM(entries), /alert/);
  const csv = DIPanel.renderPOMCSV(entries);
  assert.doesNotMatch(csv, /alert/);
  assert.match(csv, /page\.locator/);
});

test('script XPath extraction recognizes absolute paths and explicit axes without collecting ordinary paths', () => {
  const script = [
    'page.locator("/html/body/div")',
    'By.xpath("descendant::button[@id=\'save\']")',
    'driver.find_element(By.XPATH, "ancestor::section")',
    'const url = "https://example.test/a";',
    'const path = "/images/icon.svg";',
    'By.xpath("//div[@data-path=\'a\\\\b\']")',
    'By.xpath(`//div[${dynamic}]`)'
  ].join('\n');
  assert.deepEqual(extractXPaths(script).map(row => row.xpath), [
    '/html/body/div', "descendant::button[@id='save']", 'ancestor::section', "//div[@data-path='a\\b']"
  ]);
});

test('POM locator validation preserves JSON-escaped XPath characters', () => {
  const xpath = '//div[@data-path="a\\b\tvalue"]';
  const code = `page.locator(${JSON.stringify(xpath)})`;
  assert.equal(DIPanel.safeMaintenancePlaywright(code), code);
  assert.ok(renderPOM([{ name: 'item', code }]).includes(code));
});

test('script checker locates repeated lines and reports skipped templates', () => {
  const diagnostics = {};
  const rows = extractXPaths([
    'const host = "//example.test/path";',
    'By.xpath("//button");',
    'By.xpath(`//button[${index}]`);',
    'By.xpath("//button");'
  ].join('\n'), diagnostics);
  assert.deepEqual(rows, [{ xpath: '//button', occurrences: 2 }]);
  assert.deepEqual([...diagnostics.locations.get('//button')], [2, 4]);
  assert.deepEqual(diagnostics.dynamicLines, [3]);
});


test('script extraction ignores comments without losing later locator lines', () => {
  const diagnostics = {};
  const script = [
    `// Don't check "//comment"`,
    `/* Ignore '//other'
 and this apostrophe: don't */`,
    `# Don't check "//python-comment"`,
    `By.xpath("//real");`
  ].join('\n');
  assert.deepEqual(extractXPaths(script, diagnostics), [{ xpath: '//real', occurrences: 1 }]);
  assert.deepEqual([...diagnostics.locations.get('//real')], [5]);
});


test('page scans merge safely and pending results are discarded on clear and navigation', async () => {
  const ids = ['di-pom-output', 'di-pom-count', 'di-pom-record', 'di-pom-add', 'di-pom-clear', 'di-pom-copy', 'di-pom-export', 'di-pom-scan', 'di-pom-scan-status', 'di-xpath-check', 'di-xpath-script', 'di-xpath-results'];
  const nodes = Object.fromEntries(ids.map(id => [id, {
    value: '', textContent: '', handlers: {}, disabled: false,
    addEventListener(event, fn) { this.handlers[event] = fn; },
    setAttribute() {}, replaceChildren() {}, appendChild() {}
  }]));
  globalThis.document = { getElementById: id => nodes[id] };
  let resolveScan;
  const controller = DIPanel.initMaintenance({ getPayload() {}, testXPath() {}, copyText() {}, toast() {},
    scanPage: () => new Promise(resolve => { resolveScan = resolve; }) });
  let pending = nodes['di-pom-scan'].handlers.click();
  resolveScan({ entries: [{ name: 'save', code: 'page.locator("#save")', url: 'secret' },
    { name: 'duplicate', code: 'page.locator("#save")' },
    { name: 'unsafe', code: 'page.locator("x"); alert(1)' }], skipped: 2, truncated: true });
  await pending;
  assert.match(nodes['di-pom-output'].value, /this\.save = page\.locator/);
  assert.doesNotMatch(nodes['di-pom-output'].value, /duplicate|alert|secret/);
  assert.match(nodes['di-pom-scan-status'].textContent, /Added 1 field.*Skipped 3.*100.*1 already recorded/);
  pending = nodes['di-pom-scan'].handlers.click();
  nodes['di-pom-clear'].handlers.click();
  resolveScan({ entries: [{ name: 'late', code: 'page.locator("#late")' }] });
  await pending;
  assert.doesNotMatch(nodes['di-pom-output'].value, /late|save/);
  pending = nodes['di-pom-scan'].handlers.click();
  controller.resetPage();
  resolveScan({ entries: [{ name: 'late', code: 'page.locator("#late")' }] });
  await pending;
  assert.doesNotMatch(nodes['di-pom-output'].value, /late/);
  assert.equal(nodes['di-pom-scan'].disabled, false);
  delete globalThis.document;
});

test('batch healing extracts Playwright chains from test statements without reading quoted calls', () => {
  const input = [
    "await page.getByRole('button', { name: 'Save' }).click();",
    "const item = page.locator('#x');",
    "expect(page.locator('#y')).toBeVisible();",
    "await page.frameLocator('#frame').getByText('A ) B').first().click();",
    'const message = "page.locator(\'fake\')";',
    "/* page.locator('#ignored') */ const item2 = page.locator('#real');",
    'driver.findElement(By.xpath("//h1"))',
    '#content'
  ].join('\n');
  assert.deepEqual(DIPanel.parseHealInput(input), [
    "page.getByRole('button', { name: 'Save' })", "page.locator('#x')",
    "page.locator('#y')", "page.frameLocator('#frame').getByText('A ) B').first()",
    'const message = "page.locator(\'fake\')";', "page.locator('#real')", '//h1', '#content'
  ]);
});

test('POM supports safe custom class names and TypeScript output', () => {
  const entries = [{ name: 'save', xpath: '//button' }];
  const output = renderPOM(entries, { className: 'LoginPage', language: 'typescript' });
  assert.match(output, /import type \{ Page, Locator \} from "@playwright\/test"/);
  assert.match(output, /export class LoginPage/);
  assert.match(output, /readonly page: Page;/);
  assert.match(output, /readonly save: Locator;/);
  assert.match(output, /constructor\(page: Page\)/);
  for (const className of ['class', '123Bad', 'X {} alert(1)', 'string']) {
    const invalid = renderPOM(entries, { className, language: 'typescript' });
    assert.match(invalid, /export class PageObjects/);
    assert.doesNotMatch(invalid, /alert/);
  }
  assert.match(renderPOM(entries, { className: 'LoginPage' }), /export class LoginPage/);
});

test('script healing preserves intersections and refuses partial unsupported chains', () => {
  const chain = "page.locator('#a').or(page.locator('#b'))";
  const unknown = "await page.locator('#a').unsupported('x').click();";
  assert.deepEqual(DIPanel.parseHealInput(chain + '.click();\n' + unknown), [chain, unknown]);
});

test('XLSX is a valid workbook with text-only cells and no page URLs', () => {
  const { spawnSync } = require('node:child_process');
  const workbook = DIPanel.renderPOMXLSX([
    { name: 'save', xpath: '//button[@title="A & B"]', url: 'https://private.test/secret' },
    { name: 'second', code: 'page.locator("=1+1")' }
  ]);
  const check = spawnSync('python3', ['-c', `
import io, sys, zipfile, xml.etree.ElementTree as ET
z = zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))
assert z.testzip() is None
for name in z.namelist(): ET.fromstring(z.read(name))
ns = {'x': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
root = ET.fromstring(z.read('xl/worksheets/sheet1.xml'))
cells = root.findall('.//x:c', ns)
assert all(c.attrib['t'] == 'inlineStr' for c in cells)
assert not root.findall('.//x:f', ns)
values = [c.find('x:is/x:t', ns).text for c in cells]
assert values == ['Name', 'Playwright locator', 'save', 'page.locator("//button[@title=\\\\"A & B\\\\"]")', 'second', 'page.locator("=1+1")'], values
assert b'private.test' not in z.read('xl/worksheets/sheet1.xml')
`], { input: workbook, encoding: 'utf8' });
  assert.equal(check.status, 0, check.stderr);
});
