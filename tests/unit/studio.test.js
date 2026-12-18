'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../../src/panel/studio.js');
const generate = globalThis.DIPanel.generateTest;

test('generates Playwright actions and assertions with escaped values', () => {
  const code = generate([
    { type: 'playwright', locator: "page.getByRole('button', { name: 'Save' })", action: 'click' },
    { type: 'css', locator: '#name', action: 'fill', value: 'A "name"\n' },
    { type: 'xpath', locator: '//h1', action: 'text', value: 'Done' }
  ], 'playwright');
  assert.match(code, /await page\.getByRole\('button'/);
  assert.ok(code.includes('fill("A \\"name\\"\\n")'));
  assert.ok(code.includes('expect(page.locator("xpath=//h1")).toHaveText("Done")'));
  new Function('require', code);
});

test('generates Selenium steps and rejects unsupported locator conversions', () => {
  const code = generate([
    { type: 'css', locator: '#name', action: 'fill', value: 'Ada' },
    { type: 'xpath', locator: '//input', action: 'press', value: 'Enter' },
    { type: 'css', locator: '.item', action: 'count', value: '2' }
  ], 'selenium');
  assert.ok(code.includes('By.css("#name")'));
  assert.ok(code.includes('sendKeys(Key.ENTER)'));
  assert.ok(code.includes('findElements(By.css(".item"))'));
  new Function('require', code);
  assert.throws(() => generate([{ type: 'playwright', locator: "page.getByText('Hi')", action: 'click' }], 'selenium'), /requires CSS or XPath/);
  assert.throws(() => generate([{ type: 'css', locator: 'p', action: 'count', value: '-1' }], 'playwright'), /non-negative/);
});

test('translates Selenium By literals without executing pasted code', () => {
  const cases = [
    ['By.css(".save")', 'page.locator(".save")'],
    ["By.xpath('//button')", 'page.locator("xpath=//button")'],
    ["By.id('save')", 'page.locator("[id=\\"save\\"]")'],
    ["By.linkText('Save')", 'page.getByRole("link", { name: "Save", exact: true })'],
    ["By.partialLinkText('Save')", 'page.getByRole("link", { name: "Save", exact: false })']
  ];
  for (const [locator, expected] of cases) {
    assert.ok(generate([{ type: 'selenium', locator, action: 'click' }], 'playwright').includes(expected));
  }
  assert.ok(generate([{type: 'selenium', locator: 'By.cssSelector(".save")', action: 'click'}], 'selenium').includes('By.css(".save")'));
  assert.throws(() => generate([{ type: 'selenium', locator: 'By.css(process.exit())', action: 'click' }], 'playwright'), /quoted literal/);
});

test('rejects executable Playwright expressions while accepting literal locator chains', () => {
  const valid = [
    "page.locator('#x').first()",
    "page.frameLocator('#frame').getByRole('button', { name: /Save/i, exact: true })",
    "page.getByText('Hello').filter({ hasText: 'world' }).nth(0)"
  ];
  for (const locator of valid) assert.doesNotThrow(() => generate([{ type: 'playwright', locator, action: 'click' }], 'playwright'));
  const invalid = [
    "page.locator('x'); malicious()", "page.locator('x').click().constructor('alert(1)')()",
    "page.locator(`x${malicious()}`)", "page.locator(malicious())",
    "page.locator('x') || malicious()", "page.locator('x') // comment",
    "page.getByRole('button', { name: malicious() })"
  ];
  for (const locator of invalid) assert.throws(() => generate([{ type: 'playwright', locator, action: 'click' }], 'playwright'), /literal arguments/);
});

test('converts a wrapped Selenium findElement locator without accepting extra code', () => {
  const locator = 'driver.findElement(By.xpath("//h1"))';
  assert.equal(globalThis.DIPanel.seleniumLocator(locator).pw, 'page.locator("xpath=//h1")');
  assert.ok(generate([{ type: 'selenium', locator, action: 'click' }], 'selenium').includes('By.xpath("//h1")'));
  assert.throws(() => globalThis.DIPanel.seleniumLocator(locator + '; evil()'), /quoted literal/);
});

test('converts literal Python Selenium strategies without executing code', () => {
  assert.equal(DIPanel.seleniumLocator("driver.find_element(By.XPATH, '//h1')").pw, 'page.locator("xpath=//h1")');
  assert.equal(DIPanel.seleniumLocator("(By.CSS_SELECTOR, '.save')").by, 'By.css(".save")');
  assert.equal(DIPanel.seleniumLocator("By.ID, 'save'").by, 'By.id("save")');
  for (const input of ["driver.find_element(By.XPATH, get_selector())", "driver.find_element(By.XPATH, '//h1'); evil()", "(driver.find_element(By.XPATH, '//h1')", String.raw`driver.find_element(By.XPATH, '\x2f')`]) {
    assert.throws(() => DIPanel.seleniumLocator(input));
  }
});

test('records custom test ID attributes and rejects mixed settings', () => {
  const step = { type: 'playwright', locator: "page.getByTestId('save')", action: 'click' };
  assert.ok(generate([step], 'playwright', '', 'data-qa').includes('test.use({ testIdAttribute: "data-qa" });'));
  assert.ok(!generate([step], 'playwright').includes('test.use('));
  assert.throws(() => generate([{ ...step, testIdAttribute: 'data-qa' }, { ...step, testIdAttribute: 'data-testid' }], 'playwright'), /conflicting/);
  assert.ok(generate([{ ...step, testIdAttribute: 'data-qa' }], 'playwright', '', 'data-other').includes('testIdAttribute: "data-qa"'));
});

test('test builder rejects backtracking regexes in locator expressions', () => {
  assert.equal(DIPanel.validPlaywrightLocator("page.getByText(/(a+)+$/)"), false);
  assert.equal(DIPanel.validPlaywrightLocator("page.getByText(/a+$/)"), false);
  assert.equal(DIPanel.validPlaywrightLocator("page.getByText(/^a+$/i)"), true);
});

test('parses regex literals with escaped slashes and character classes without accepting comments', () => {
  const valid = [String.raw`page.getByText(/a\/b/)`, String.raw`page.getByText(/[a/b]/)`, String.raw`page.getByText(/\[x\]/)`];
  const invalid = [String.raw`page.getByText(/[a/b/)`, String.raw`page.getByText(/abc)`, 'page.getByText(/* comment */)', 'page.getByText(// comment\n)', 'page.getByText(/abc/ii)', 'page.getByText(/(/)'];
  for (const locator of valid) assert.equal(globalThis.DIPanel.validPlaywrightLocator(locator), true, locator);
  for (const locator of invalid) assert.equal(globalThis.DIPanel.validPlaywrightLocator(locator), false, locator);
});

test('accepts a single optional Selenium trailing semicolon', () => {
  for (const locator of ['By.css("p");', 'driver.findElement(By.xpath("//h1"));  ']) {
    assert.doesNotThrow(() => globalThis.DIPanel.seleniumLocator(locator));
  }
  assert.throws(() => globalThis.DIPanel.seleniumLocator('By.css("p"); evil();'));
  assert.throws(() => globalThis.DIPanel.seleniumLocator('By.css("p");;'));
});

test('rejects ambiguous single-quoted escapes and unsafe counts', () => {
  assert.throws(() => DIPanel.seleniumLocator(String.raw`By.css('\x23save')`), /Invalid quoted/);
  assert.equal(DIPanel.seleniumLocator(String.raw`By.css('a\\b')`).by, String.raw`By.css("a\\b")`);
  assert.throws(() => generate([{ type: 'css', locator: 'p', action: 'count', value: '9007199254740992' }], 'playwright'), /safe integer/);
});

test('adds an optional validated starting URL to both test formats', () => {
  const steps = [{ type: 'css', locator: '#save', action: 'click' }];
  const url = 'https://example.com/start?name="Ada"';
  const pw = generate(steps, 'playwright', url);
  const selenium = generate(steps, 'selenium', url);
  assert.ok(pw.includes(`await page.goto(${JSON.stringify(url)});`));
  assert.ok(selenium.includes(`await driver.get(${JSON.stringify(url)});`));
  assert.ok(pw.indexOf('page.goto') < pw.indexOf('.click()'));
  assert.ok(selenium.indexOf('driver.get') < selenium.indexOf('.click()'));
  assert.throws(() => generate(steps, 'playwright', 'javascript:alert(1)'), /complete http/);
  assert.ok(generate(steps, 'playwright').includes('// Navigate to your application'));
  new Function('require', pw);
  new Function('require', selenium);
});

test('studio interface updates generated navigation as the URL changes', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { ROOT, launchBrowser } = require('../helpers/harness');
  const html = fs.readFileSync(path.join(ROOT, 'src/panel/panel.html'), 'utf8');
  const fragment = html.match(/<section class="card tool-card" id="di-studio-card"[\s\S]*?<\/section>/)[0];
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.setContent(fragment);
    await page.addScriptTag({ path: path.join(ROOT, 'src/panel/studio.js') });
    await page.evaluate(() => DIPanel.initStudio());
    await page.getByLabel('Starting URL (optional)').fill('https://example.com/');
    await page.locator('#studio-locator').fill('#save');
    await page.locator('#studio-add').click();
    await page.locator('#studio-locator').fill('#cancel');
    await page.locator('#studio-add').click();
    await page.getByRole('button', { name: 'Move up step 2' }).click();
    const reordered = await page.locator('#studio-code').inputValue();
    assert.ok(reordered.indexOf('#cancel') < reordered.indexOf('#save'));
    assert.ok((await page.locator('#studio-code').inputValue()).includes('await page.goto("https://example.com/")'));
    await page.locator('#studio-output').selectOption('selenium');
    assert.ok((await page.locator('#studio-code').inputValue()).includes('await driver.get("https://example.com/")'));
    await page.getByLabel('Starting URL (optional)').fill('invalid');
    assert.equal(await page.locator('#studio-code').inputValue(), '');
    assert.match(await page.locator('#studio-status').textContent(), /complete http/);
  } finally { await browser.close(); }
});


test('test ID settings are detected from locator calls, not string contents', () => {
  const literal = { type: 'playwright', action: 'click', locator: 'page.getByText(".getByTestId(")', testIdAttribute: 'data-other' };
  const actual = { type: 'playwright', action: 'click', locator: 'page.getByTestId("save")', testIdAttribute: 'data-qa' };
  assert.doesNotMatch(generate([literal], 'playwright'), /testIdAttribute/);
  assert.match(generate([literal, actual], 'playwright'), /testIdAttribute: "data-qa"/);
});


test('current selection keeps its test ID setting until the locator is edited', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { ROOT, launchBrowser } = require('../helpers/harness');
  const html = fs.readFileSync(path.join(ROOT, 'src/panel/panel.html'), 'utf8');
  const fragment = html.match(/<section class="card tool-card" id="di-studio-card"[\s\S]*?<\/section>/)[0];
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.setContent(fragment);
    await page.addScriptTag({ path: path.join(ROOT, 'src/panel/studio.js') });
    await page.evaluate(() => {
      window.preference = 'data-new';
      DIPanel.initStudio(() => ({ locator: "page.getByTestId('save')", type: 'playwright', testIdAttribute: 'data-picked' }), () => window.preference);
    });
    await page.locator('#studio-current').click();
    await page.evaluate(() => { window.preference = 'data-later'; });
    await page.locator('#studio-add').click();
    assert.match(await page.locator('#studio-code').inputValue(), /testIdAttribute: "data-picked"/);
    await page.locator('#studio-clear').click();
    await page.locator('#studio-locator').fill("page.getByTestId('other')");
    await page.locator('#studio-add').click();
    assert.match(await page.locator('#studio-code').inputValue(), /testIdAttribute: "data-later"/);
  } finally { await browser.close(); }
});

test('batch converter supports literal annotations, By, CSS and XPath', () => {
  assert.equal(DIPanel.convertBatchLocator('@FindBy(id = "save")'), 'page.locator("[id=\\"save\\"]")');
  assert.equal(DIPanel.convertBatchLocator('By.xpath("//h1")'), 'page.locator("xpath=//h1")');
  assert.equal(DIPanel.convertBatchLocator('.save'), 'page.locator(".save")');
  assert.equal(DIPanel.convertBatchLocator('//h1'), 'page.locator("xpath=//h1")');
  assert.throws(() => DIPanel.convertBatchLocator('@FindBy(id = lookup())'));
  assert.throws(() => DIPanel.convertBatchLocator('By.id(lookup())'));
});

test('batch converter validates each row and clears page results', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { ROOT, launchBrowser } = require('../helpers/harness');
  const html = fs.readFileSync(path.join(ROOT, 'src/panel/panel.html'), 'utf8');
  const fragment = html.match(/<section class="card tool-card" id="di-studio-card"[\s\S]*?<\/section>/)[0];
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.setContent(fragment);
    await page.addScriptTag({ path: path.join(ROOT, 'src/panel/studio.js') });
    await page.evaluate(() => { window.studio = DIPanel.initStudio(null, null, async () => ({ count: 1, recommendation: "page.getByText('Save')" })); });
    await page.locator('#studio-batch').fill('By.id("save")\n@FindBy(id = lookup())\n//h1');
    await page.locator('#studio-batch-convert').click();
    await page.waitForFunction(() => document.querySelectorAll('#studio-batch-results li').length === 3 && document.querySelector('#studio-batch-results li:last-child').textContent.includes('1 match'));
    const rows = await page.locator('#studio-batch-results li').allTextContents();
    assert.match(rows[0], /Alternative: page.getByText/);
    assert.match(rows[1], /single literal/);
    assert.match(rows[2], /1 match/);
    await page.evaluate(() => window.studio.resetPage());
    assert.equal(await page.locator('#studio-batch-results li').count(), 0);
    assert.equal(await page.locator('#studio-batch').inputValue(), '');
    await page.locator('#studio-batch').fill(Array(201).fill('.x').join('\n'));
    await page.locator('#studio-batch-convert').click();
    assert.match(await page.locator('#studio-batch-results').textContent(), /200 lines/);
  } finally { await browser.close(); }
});


test('quick add uses selected value and the picked test ID attribute', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { ROOT, launchBrowser } = require('../helpers/harness');
  const html = fs.readFileSync(path.join(ROOT, 'src/panel/panel.html'), 'utf8');
  const fragment = html.match(/<section class="card tool-card" id="di-studio-card"[\s\S]*?<\/section>/)[0];
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.setContent(fragment);
    await page.addScriptTag({ path: path.join(ROOT, 'src/panel/studio.js') });
    await page.evaluate(() => { window.studio = DIPanel.initStudio(null, () => 'data-new'); });
    await page.locator('#studio-value').fill('Ada');
    assert.equal(await page.evaluate(() => window.studio.addPlaywrightStep("page.getByTestId('name')", 'fill', 'data-picked')), true);
    const code = await page.locator('#studio-code').inputValue();
    assert.match(code, /testIdAttribute: "data-picked"/);
    assert.match(code, /fill\("Ada"\)/);
    assert.equal(await page.evaluate(() => window.studio.addPlaywrightStep("page.getByTestId('bad'); evil()", 'click', 'data-picked')), false);
  } finally { await browser.close(); }
});
