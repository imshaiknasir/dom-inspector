'use strict';


const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { ROOT, launchBrowser } = require('../helpers/harness');

let browser;
let page;

before(async () => {
  browser = await launchBrowser();
  page = await browser.newPage();
  await page.addScriptTag({ path: path.join(ROOT, 'src/panel/panel-converters.js') });
});

after(async () => { if (browser) await browser.close(); });

test('panel converters: getByTestId maps to Python, Java and C#', async () => {
  const out = await page.evaluate(() => ({
    py: DIPanel.convertPlaywright("page.getByTestId('save-btn')", 'python'),
    java: DIPanel.convertPlaywright("page.getByTestId('save-btn')", 'java'),
    cs: DIPanel.convertPlaywright("page.getByTestId('save-btn')", 'csharp')
  }));
  assert.equal(out.py, 'page.get_by_test_id("save-btn")');
  assert.equal(out.java, 'page.getByTestId("save-btn")');
  assert.equal(out.cs, 'Page.GetByTestId("save-btn")');
});

test('panel converters: role options keep name and exact flags', async () => {
  const input = "page.getByRole('button', { name: 'Save changes', exact: true })";
  const out = await page.evaluate((code) => ({
    py: DIPanel.convertPlaywright(code, 'python'),
    java: DIPanel.convertPlaywright(code, 'java'),
    cs: DIPanel.convertPlaywright(code, 'csharp')
  }), input);
  assert.equal(out.py, 'page.get_by_role("button", name="Save changes", exact=True)');
  assert.equal(out.java, 'page.getByRole(AriaRole.BUTTON, new Page.GetByRoleOptions().setName("Save changes").setExact(true))');
  assert.equal(out.cs, 'Page.GetByRole(AriaRole.Button, new() { Name = "Save changes", Exact = true })');
});

test('panel converters: locator and frameLocator chains remain valid', async () => {
  const out = await page.evaluate(() => ({
    locator: DIPanel.convertPlaywright("page.locator('#save')", 'python'),
    xpath: DIPanel.convertPlaywright("page.locator(`//*[@id='save']`)", 'csharp'),
    frame: DIPanel.convertPlaywright("page.frameLocator('#frame').getByTestId('inner-btn')", 'python'),
    javaFrame: DIPanel.convertPlaywright("page.frameLocator('#frame').getByTestId('inner-btn')", 'java')
  }));
  assert.equal(out.locator, 'page.locator("#save")');
  assert.equal(out.xpath, 'Page.Locator("//*[@id=\'save\']")');
  assert.equal(out.frame, 'page.frame_locator("#frame").get_by_test_id("inner-btn")');
  assert.equal(out.javaFrame, 'page.frameLocator("#frame").getByTestId("inner-btn")');
});

test('panel converters: regex role names use the language regex idioms', async () => {
  const input = "page.getByRole('button', { name: /Save/i })";
  const out = await page.evaluate((code) => ({
    py: DIPanel.convertPlaywright(code, 'python'),
    java: DIPanel.convertPlaywright(code, 'java'),
    cs: DIPanel.convertPlaywright(code, 'csharp')
  }), input);
  assert.equal(out.py, 'page.get_by_role("button", name=re.compile("Save", re.I))');
  assert.equal(out.java, 'page.getByRole(AriaRole.BUTTON, new Page.GetByRoleOptions().setName(Pattern.compile("Save", Pattern.CASE_INSENSITIVE)))');
  assert.equal(out.cs, 'Page.GetByRole(AriaRole.Button, new() { Name = new Regex("Save", RegexOptions.IgnoreCase) })');
});

test('panel converters: Python booleans and regex escapes retain their meaning', async () => {
  const out = await page.evaluate(() => ({
    exact: DIPanel.convertPlaywright("page.getByText('Save', { exact: false })", 'python'),
    py: DIPanel.convertPlaywright(String.raw`page.getByRole('button', { name: /a\d+\/b/ })`, 'python'),
    java: DIPanel.convertPlaywright(String.raw`page.getByRole('button', { name: /a\d+\/b/ })`, 'java'),
    cs: DIPanel.convertPlaywright(String.raw`page.getByRole('button', { name: /a\d+\/b/ })`, 'csharp')
  }));
  assert.equal(out.exact, 'page.get_by_text("Save", exact=False)');
  assert.equal(out.py, String.raw`page.get_by_role("button", name=re.compile("a\\d+/b"))`);
  assert.equal(out.java, String.raw`page.getByRole(AriaRole.BUTTON, new Page.GetByRoleOptions().setName(Pattern.compile("a\\d+/b")))`);
  assert.equal(out.cs, String.raw`Page.GetByRole(AriaRole.Button, new() { Name = new Regex("a\\d+/b") })`);
});

test('panel converters: quoted values are unescaped and re-quoted', async () => {
  const out = await page.evaluate(() => ({
    doubled: DIPanel.toDoubleQuoted("page.getByText('it\\'s')"),
    converted: DIPanel.convertPlaywright("page.getByText('it\\'s')", 'python')
  }));
  assert.equal(out.doubled, 'page.getByText("it\'s")');
  assert.equal(out.converted, 'page.get_by_text("it\'s")');
});

test('panel converters: method-like text inside values is not rewritten', async () => {
  const input = "page.getByText('.getByText(hi)').getByTestId('a.locator(b)')";
  const out = await page.evaluate((code) => ({
    py: DIPanel.convertPlaywright(code, 'python'),
    java: DIPanel.convertPlaywright(code, 'java'),
    cs: DIPanel.convertPlaywright(code, 'csharp')
  }), input);
  assert.equal(out.py, 'page.get_by_text(".getByText(hi)").get_by_test_id("a.locator(b)")');
  assert.equal(out.java, 'page.getByText(".getByText(hi)").getByTestId("a.locator(b)")');
  assert.equal(out.cs, 'Page.GetByText(".getByText(hi)").GetByTestId("a.locator(b)")');
});

test('panel converters: quoted option and regex syntax and marker text survive', async () => {
  const input = `page.getByText('.getByRole("button", { name: /Save/i }) { exact: true } __DI_QUOTED_SYNTAX__D .__DI_RR_0__()').getByRole('button', { name: /Save/i })`;
  const out = await page.evaluate((code) => DIPanel.convertPlaywright(code, 'python'), input);
  assert.equal(out, `page.get_by_text(".getByRole(\\"button\\", { name: /Save/i }) { exact: true } __DI_QUOTED_SYNTAX__D .__DI_RR_0__()").get_by_role("button", name=re.compile("Save", re.I))`);
});

test('panel converters: JavaScript hex and Unicode escapes decode correctly', async () => {
  const cases = [String.raw`page.getByText('\x41\u0042\u{43}')`, String.raw`page.getByText('a\\b')`];
  const results = await page.evaluate(inputs => inputs.map(input => DIPanel.convertPlaywright(input, 'python')), cases);
  assert.deepEqual(results, ['page.get_by_text("ABC")', String.raw`page.get_by_text("a\\b")`]);
});

test('panel converters: unsupported or malformed syntax is reported', async () => {
  const inputs = [String.raw`page.getByText('\u12zz')`, 'page.getByText(`hi ${name}`)', "page.getByText('hi').first()", "page.getByRole('button', { name: /save/g })", "page.getByRole('fake')", "page.getByText('x', { hasText: 'y' })"];
  const results = await page.evaluate(inputs => inputs.map(input => DIPanel.convertPlaywright(input, 'python')), inputs);
  for (const result of results) assert.match(result, /^Unsupported locator/);
  const java = await page.evaluate(() => DIPanel.convertPlaywright("page.frameLocator('#f').getByText('x', { exact: true })", 'java'));
  assert.match(java, /^Unsupported locator/);
});

test('converter preserves literal whitespace while accepting spaced syntax', async () => {
  const pairs = [
    ['page . getByText ( "hello world" )', 'page.getByText("hello world")'],
    ['page . getByRole ( "button" , { name: /hello world/i } )', 'page.getByRole("button", {name: /hello world/i})']
  ];
  const results = await page.evaluate(pairs => pairs.map(pair => ['python', 'java', 'csharp'].map(lang => pair.map(code => DIPanel.convertPlaywright(code, lang)))), pairs);
  for (const pair of results) for (const [spaced, compact] of pair) {
    assert.equal(spaced, compact);
    assert.ok(spaced.includes('hello world'), spaced);
    assert.ok(!spaced.startsWith('Unsupported'), spaced);
  }
});
