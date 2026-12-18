'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launchBrowser, openFixture, injectGenerators } = require('../helpers/harness');

let browser;
let page;
let aria;

before(async () => {
  browser = await launchBrowser();
  page = await openFixture(browser, 'fixture.html');
  aria = await openFixture(browser, 'fixtures/aria.html');
});

after(async () => { if (browser) await browser.close(); });

test('validate: detects CSS, XPath and Playwright inputs', async () => {
  const out = await page.evaluate(() => ({
    css: DI.validate.detectType('#save'),
    xpath: DI.validate.detectType('//button'),
    indexedXPath: DI.validate.detectType('(//button)[1]'),
    playwright: DI.validate.detectType("page.getByText('x')"),
    shorthandPlaywright: DI.validate.detectType('getByRole("button")'),
    relativeXPath: DI.validate.detectType('html/body/button[1]'),
    axisXPath: DI.validate.detectType('following-sibling::button'),
    empty: DI.validate.detectType('')
  }));
  assert.equal(out.css, 'css');
  assert.equal(out.xpath, 'xpath');
  assert.equal(out.indexedXPath, 'xpath');
  assert.equal(out.playwright, 'playwright');
  assert.equal(out.shorthandPlaywright, 'playwright');
  assert.equal(out.relativeXPath, 'xpath');
  assert.equal(out.axisXPath, 'xpath');
  assert.equal(out.empty, 'css');
});

test('validate: CSS, XPath and Playwright locators resolve', async () => {
  const out = await page.evaluate(() => ({
    css: DI.validate.test('auto', '#save'),
    xpath: DI.validate.test('auto', '//button[@id="save"]'),
    pw: DI.validate.test('playwright', "page.getByTestId('save-btn')"),
    label: DI.validate.test('playwright', "page.getByLabel('Email address')"),
    role: DI.validate.test('playwright', "page.getByRole('button', { name: 'Save changes', exact: true })")
  }));
  assert.equal(out.css.ok, true);
  assert.equal(out.css.type, 'css');
  assert.equal(out.css.count, 1);
  assert.equal(out.xpath.ok, true);
  assert.equal(out.xpath.type, 'xpath');
  assert.equal(out.xpath.count, 1);
  assert.equal(out.pw.ok, true);
  assert.equal(out.pw.count, 1);
  assert.equal(out.label.ok, true);
  assert.equal(out.label.count, 1);
  assert.equal(out.role.ok, true);
  assert.equal(out.role.count, 1);
});

test('validate: deep selectors find open-shadow descendants', async () => {
  const out = await page.evaluate(() => ({
    css: DI.validate.test('css', '#shadowbtn'),
    pw: DI.validate.test('playwright', "page.getByTestId('shadow-btn')")
  }));
  assert.equal(out.css.ok, true);
  assert.equal(out.css.count, 1);
  assert.equal(out.pw.ok, true);
  assert.equal(out.pw.count, 1);
});

test('validate: ARIA label, role and attribute locators', async () => {
  const out = await aria.evaluate(() => ({
    labelled: DI.validate.test('playwright', "page.getByRole('button', { name: 'Labelled button', exact: true })"),
    placeholder: DI.validate.test('playwright', "page.getByPlaceholder('you@example.com')"),
    alt: DI.validate.test('playwright', "page.getByAltText('Company logo')"),
    title: DI.validate.test('playwright', "page.getByTitle('Wrapped title')")
  }));
  for (const [name, result] of Object.entries(out)) {
    assert.equal(result.ok, true, name);
    assert.equal(result.count, 1, name);
  }
});

test('validate: invalid CSS reports a parser error', async () => {
  const out = await page.evaluate(() => DI.validate.test('css', 'div['));
  assert.equal(out.ok, false);
  assert.ok(out.error);
  assert.equal(out.count, 0);
});

test('validate: invalid XPath reports an error', async () => {
  const out = await page.evaluate(() => DI.validate.test('xpath', '//div['));
  assert.equal(out.ok, false);
  assert.ok(out.error);
  assert.equal(out.count, 0);
});

test('validate: unmatched but valid locator is not ok', async () => {
  const out = await page.evaluate(() => DI.validate.test('css', '.does-not-exist'));
  assert.equal(out.ok, false);
  assert.equal(out.count, 0);
  assert.ok(out.error);
});

test('validate: empty locator is rejected', async () => {
  const out = await page.evaluate(() => DI.validate.test('css', '   '));
  assert.equal(out.ok, false);
  assert.equal(out.count, 0);
  assert.equal(out.error, 'Empty locator');
});

test('validate: highlight applies and clearHighlight restores inline styles', async () => {
  const out = await page.evaluate(() => {
    const el = document.getElementById('link');
    el.style.outline = '1px solid rgb(1, 2, 3)';
    el.style.outlineOffset = '3px';
    DI.validate.highlight([el]);
    // Chromium versions serialize shorthand CSS in different orders.
    const read = () => [el.style.outlineWidth, el.style.outlineStyle, el.style.outlineColor, el.style.outlineOffset];
    const applied = read();
    DI.validate.clearHighlight();
    const restored = read();
    el.removeAttribute('style');
    return { applied, restored };
  });
  assert.deepEqual(out.applied, ['2px', 'solid', 'rgb(255, 90, 31)', '1px']);
  assert.deepEqual(out.restored, ['1px', 'solid', 'rgb(1, 2, 3)', '3px']);
});

test('validate: index XPath is detected and counted', async () => {
  const out = await page.evaluate(() => {
    const xpath = DI.xpath.indexed(document.getElementById('link')).xpath;
    return { xpath, result: DI.validate.test('auto', xpath) };
  });
  assert.ok(out.xpath.startsWith('('));
  assert.equal(out.result.type, 'xpath');
  assert.equal(out.result.ok, true);
  assert.equal(out.result.count, 1);
});

test('validate: getByLabel resolves form controls inside shadow roots', async () => {
  const out = await page.evaluate(() => {
    const host = document.createElement('div');
    host.id = 'label-host';
    document.body.appendChild(host);
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = '<label for="deep-input">Deep label</label><input id="deep-input">';
    const generated = DI.playwright.countExpr("page.getByLabel('Deep label')");
    const validated = DI.validate.test('playwright', "page.getByLabel('Deep label')");
    const scoped = DI.validate.resolve("playwright", "page.locator('body').getByLabel('Deep label')");
    const target = scoped.elements[0] === root.querySelector('input');
    host.remove();
    return { generated, validated, target };
  });
  assert.equal(out.target, true);
  assert.equal(out.generated, 1);
  assert.equal(out.validated.ok, true);
  assert.equal(out.validated.count, 1);
});

test('validate: resolve returns elements and parser errors directly', async () => {
  const out = await page.evaluate(() => ({
    css: DI.validate.resolve('css', '#save'),
    badCss: DI.validate.resolve('css', 'div['),
    xpath: DI.validate.resolve('xpath', '//button[@id="save"]'),
    pw: DI.validate.resolve('playwright', "page.getByTestId('save-btn')")
  }));
  out.pwId = await page.evaluate(() => DI.validate.resolve('playwright', "page.getByTestId('save-btn')").elements[0].id);
  assert.equal(out.css.error, null);
  assert.equal(out.css.elements.length, 1);
  assert.equal(out.badCss.elements.length, 0);
  assert.ok(out.badCss.error);
  assert.equal(out.xpath.elements.length, 1);
  assert.equal(out.xpath.error, null);
  assert.equal(out.pw.elements.length, 1);
  assert.equal(out.pwId, 'save');
});

test('validate: bare Playwright locator() expressions are auto-detected', async () => {
  const out = await page.evaluate(() => ({
    css: DI.validate.detectType("locator('#save')"),
    xpath: DI.validate.detectType('locator(`//button[@id="save"]`)'),
    tested: DI.validate.test('auto', "locator('#save')"),
    xpathTested: DI.validate.test('auto', 'locator(`//button[@id="save"]`)')
  }));
  assert.equal(out.css, 'playwright');
  assert.equal(out.xpath, 'playwright');
  assert.equal(out.tested.type, 'playwright');
  assert.equal(out.tested.ok, true);
  assert.equal(out.tested.count, 1);
  assert.equal(out.xpathTested.type, 'playwright');
  assert.equal(out.xpathTested.ok, true);
  assert.equal(out.xpathTested.count, 1);
});

test('validate: Playwright string engines and regex arguments resolve', async () => {
  const cases = [
    ["page.locator('css=#save')", page.locator('css=#save')],
    ["page.locator('xpath=//button[@id=\"save\"]')", page.locator('xpath=//button[@id="save"]')],
    ["page.locator('text=Save changes')", page.locator('text=Save changes')],
    ['page.getByText(/save changes/i)', page.getByText(/save changes/i)],
    ['page.getByLabel(/email/i)', page.getByLabel(/email/i)],
    ['page.getByTestId(/save-/)', page.getByTestId(/save-/)]
  ];
  for (const [expr, real] of cases) {
    const local = await page.evaluate((value) => DI.validate.test('playwright', value).count, expr);
    assert.equal(local, await real.count(), expr);
  }
});

test('validate: chained filters narrow the resolved set', async () => {
  const cases = [
    ["page.getByRole('button').filter({ hasText: 'Save changes' })", page.getByRole('button').filter({ hasText: 'Save changes' })],
    ["page.locator('button', { hasText: 'Save changes' })", page.locator('button', { hasText: 'Save changes' })]
  ];
  for (const [expr, real] of cases) {
    const local = await page.evaluate((value) => DI.validate.test('playwright', value).count, expr);
    assert.equal(local, await real.count(), expr);
  }
});

test('validate: highlight caps marks and skips detached nodes', async () => {
  const local = await browser.newPage();
  try {
    await local.setContent(`<!doctype html><html><body>
      ${Array.from({ length: 505 }, () => '<div class="h">x</div>').join('')}
    </body></html>`);
    await injectGenerators(local);
    const out = await local.evaluate(() => {
      const nodes = [...document.querySelectorAll('.h')];
      const detached = document.createElement('div');
      detached.style.outline = '1px solid red';
      DI.validate.highlight(nodes.concat([detached]));
      const marked = nodes.filter(({style}) => style.outlineWidth === '2px' && style.outlineStyle === 'solid').length;
      const detachedOutline = [detached.style.outlineWidth, detached.style.outlineStyle, detached.style.outlineColor];
      DI.validate.clearHighlight();
      const cleared = nodes.filter(({style}) => style.outlineWidth || style.outlineStyle || style.outlineColor).length;
      return { marked, detachedOutline, cleared };
    });
    assert.deepEqual(out, { marked: 500, detachedOutline: ['1px', 'solid', 'red'], cleared: 0 });
  } finally {
    await local.close();
  }
});

test('validate: non-element XPath is not a valid element locator', async () => {
  const out = await page.evaluate(() => ({
    attribute: DI.validate.test('xpath', '//button/@id'),
    text: DI.validate.test('xpath', "//button/text()")
  }));
  assert.deepEqual({ ok: out.attribute.ok, count: out.attribute.count }, { ok: false, count: 0 });
  assert.deepEqual({ ok: out.text.ok, count: out.text.count }, { ok: false, count: 0 });
});

test('validate: bare XPath id() is detected', async () => {
  const out = await page.evaluate(() => {
    const result = DI.validate.test('auto', "id('save')");
    return { type: DI.validate.detectType("id('save')"), ok: result.ok, count: result.count };
  });
  assert.deepEqual(out, { type: 'xpath', ok: true, count: 1 });
});

test('validate: await-prefixed Playwright snippets are detected', async () => {
  const out = await page.evaluate(() => {
    const expr = "await page.getByTestId('save-btn')";
    const result = DI.validate.test('auto', expr);
    return { type: DI.validate.detectType(expr), ok: result.ok, count: result.count, resultType: result.type };
  });
  assert.deepEqual(out, { type: 'playwright', ok: true, count: 1, resultType: 'playwright' });
});

test('validate: frame locators reject ambiguous frame matches', async () => {
  const result = await page.evaluate(() => {
    const a = document.createElement('iframe');
    const b = document.createElement('iframe');
    a.className = b.className = 'ambiguous-test-frame';
    document.body.append(a, b);
    const result = DI.validate.test('playwright', "page.frameLocator('.ambiguous-test-frame').locator('body')");
    a.remove(); b.remove();
    return { ok: result.ok, error: result.error };
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /multiple elements/);
});

test('validate: counts hidden duplicates in separate frames without merging their scopes', async () => {
  const result = await page.evaluate(() => {
    const frames = [document.createElement('iframe'), document.createElement('iframe')];
    frames[0].id = frames[1].id = 'fixture-frame-dupe';
    frames[1].style.display = 'none';
    document.body.append(...frames);
    for (const frame of frames) {
      const host = frame.contentDocument.createElement('div');
      host.attachShadow({ mode: 'open' }).innerHTML = '<input id="fixture-shadow-dupe">';
      frame.contentDocument.body.append(host);
    }
    const target = frames[0].contentDocument.querySelector('div').shadowRoot.querySelector('input');
    const result = {
      frames: DI.validate.test('auto', '#fixture-frame-dupe').count,
      inputs: DI.validate.test('auto', '#fixture-shadow-dupe').count,
      local: DI.css.best(target).count
    };
    frames.forEach((frame) => frame.remove());
    return result;
  });
  assert.deepEqual(result, { frames: 2, inputs: 2, local: 1 });
});

test('validate: quoted role names retain both quote styles and unsafe regex does not broaden the match', async () => {
  const result = await page.evaluate(() => {
    const button = document.createElement('button');
    button.textContent = 'She said "don\'t"';
    document.body.append(button);
    const expr = DI.playwright.generate(button).find(item => item.type === 'getByRole' && item.selector.includes('exact: true')).selector;
    const good = DI.validate.test('playwright', expr);
    const bad = DI.validate.test('playwright', "page.getByRole('button', {name: /(a+)+$/})");
    const invalid = DI.validate.test('playwright', "page.locator('[')");
    const out = [good.count, good.elements[0] === button, DI.playwright.countExpr(expr), bad.count, bad.error, invalid.error];
    button.remove();
    return out;
  });
  assert.deepEqual(result.slice(0, 4), [1, true, 1, 0]);
  assert.match(result[4], /unsupported/);
  assert.match(result[5], /selector/i);
});

test('validate: engine prefixes stay inside frameLocator scope', async () => {
  const result = await page.evaluate(() => DI.validate.test('playwright', "page.frameLocator('#frame').locator('css=#inner')").count);
  assert.equal(result, 1);
});

test('validate: filter-like text inside quoted getByText arguments remains literal', async () => {
  const result = await page.evaluate(() => {
    const elements = ["Example .filter({hasText: 'hello'})", `Quote "one" and apostrophe 'two' \\ path .filter({hasText: 'hello'})`].map((text) => {
      const el = document.createElement('p');
      el.textContent = text;
      document.body.append(el);
      return el;
    });
    const results = elements.map((el) => {
      const expr = `page.getByText(${JSON.stringify(el.textContent)}, { exact: true })`;
      const found = DI.validate.resolve('playwright', expr);
      return { count: found.elements.length, target: found.elements[0] === el, error: found.error, engine: DI.playwright.countExpr(expr) };
    });
    elements.forEach((el) => el.remove());
    return results;
  });
  assert.deepEqual(result, [
    { count: 1, target: true, error: null, engine: 1 },
    { count: 1, target: true, error: null, engine: 1 }
  ]);
});

test('validate: repeated filters apply quoted expressions and nth in order', async () => {
  const result = await page.evaluate(() => {
    const parent = document.createElement('div');
    const texts = ["hello 'friend' first", "hello 'friend' skip", "hello 'friend' last", 'unrelated'];
    for (const text of texts) {
      const item = document.createElement('div');
      item.className = 'filter-chain-fixture';
      item.textContent = text;
      parent.append(item);
    }
    document.body.append(parent);
    const expr = `page.locator('.filter-chain-fixture').filter({ hasText: "hello 'friend'" }).filter({ hasNotText: 'skip' }).nth(1)`;
    const found = DI.validate.resolve('playwright', expr);
    const out = { count: found.elements.length, text: found.elements[0]?.textContent, error: found.error, engine: DI.playwright.countExpr(expr) };
    parent.remove();
    return out;
  });
  assert.deepEqual(result, { count: 1, text: "hello 'friend' last", error: null, engine: 1 });
});

test('validate: malformed filter chains return an error rather than partial matches', async () => {
  const results = await page.evaluate(() => [
    "page.locator('button').filter({ hasText: 'Save'",
    "page.locator('button').filter({ hasText: 'Save' }).filter({ hasNotText: 'x' }",
    "page.locator('button').filter({ hasText: 'Save' }).nth(nope)",
    "page.locator('button').filter({ unsupported: 'Save' })",
    "page.locator('button', { unsupported: 'Save' })"
  ].map((expr) => {
    const found = DI.validate.resolve('playwright', expr);
    return { count: found.elements.length, error: found.error };
  }));
  for (const result of results) {
    assert.equal(result.count, 0);
    assert.ok(result.error, 'invalid expression should produce an error');
  }
});

test('validate: quoted braces and visibility text in locator options and regex filters', async () => {
  const result = await page.evaluate(() => {
    const parent = document.createElement('div');
    for (const text of ['Start { visible: false } alpha/42', 'Start { visible: false } beta/17', 'Start alpha/42']) {
      const item = document.createElement('div');
      item.className = 'filter-option-fixture';
      item.textContent = text;
      parent.append(item);
    }
    document.body.append(parent);
    const expr = `page.locator('.filter-option-fixture', { hasText: '{ visible: false }' }).filter({ hasText: /alpha\\/42/ })`;
    const found = DI.validate.resolve('playwright', expr);
    const out = { count: found.elements.length, text: found.elements[0]?.textContent, error: found.error, engine: DI.playwright.countExpr(expr) };
    parent.remove();
    return out;
  });
  assert.deepEqual(result, { count: 1, text: 'Start { visible: false } alpha/42', error: null, engine: 1 });
});

test('validate: locator method names inside literals preserve target identity and real scopes', async () => {
  const results = await page.evaluate(() => {
    const wrapper = document.createElement('div');
    const target = document.createElement('div');
    target.id = 'method-literal-target';
    target.textContent = "Example .getByRole('heading')";
    target.setAttribute('data-method', "Example .getByRole('heading')");
    const decoy = document.createElement('h2');
    decoy.id = 'method-literal-decoy';
    decoy.textContent = 'Decoy';
    const regexText = document.createElement('p');
    regexText.id = 'method-regex-target';
    regexText.textContent = 'Example .getByText(/decoy/)';
    const label = document.createElement('label');
    label.htmlFor = 'method-label-target';
    label.textContent = "Label .getByRole('heading')";
    const input = document.createElement('input');
    input.id = 'method-label-target';
    const role = document.createElement('button');
    role.id = 'method-role-target';
    role.setAttribute('aria-label', "Example .getByText('decoy')");
    const scope = document.createElement('section');
    scope.className = 'method-scope-fixture';
    const scoped = document.createElement('button');
    scoped.id = 'method-scoped-target';
    scoped.textContent = 'Choose target';
    scope.append(scoped);
    const outside = document.createElement('button');
    outside.id = 'method-scoped-decoy';
    outside.textContent = 'Choose target';
    wrapper.append(target, decoy, regexText, label, input, role, scope, outside);
    document.body.append(wrapper);
    const cases = [
      [`page.getByText(${JSON.stringify(target.textContent)}, { exact: true })`, target.id],
      [`page.locator(${JSON.stringify(`[data-method="Example .getByRole('heading')"]`)})`, target.id],
      [`page.getByText(${JSON.stringify(regexText.textContent)}, { exact: true })`, regexText.id],
      [`page.getByLabel(${JSON.stringify(label.textContent)}, { exact: true })`, input.id],
      [`page.getByRole('button', { name: ${JSON.stringify(role.getAttribute('aria-label'))}, exact: true })`, role.id],
      [`page.locator('.method-scope-fixture').getByRole('button').filter({ hasText: 'Choose target' })`, scoped.id]
    ];
    const results = cases.map(([expression, expected]) => {
      const result = DI.validate.resolve('playwright', expression);
      return { expression, expected, ids: result.elements.map((el) => el.id), error: result.error, count: DI.playwright.countExpr(expression) };
    });
    wrapper.remove();
    return results;
  });
  for (const result of results) {
    assert.equal(result.error, null, result.expression);
    assert.deepEqual(result.ids, [result.expected], result.expression);
    assert.equal(result.count, 1, result.expression);
  }
});

test('validate: locator intersections and unions preserve element identity and document order', async () => {
  const root = page.locator('#set-operation-fixture');
  await page.evaluate(() => {
    const wrapper = document.createElement('div');
    wrapper.id = 'set-operation-fixture';
    wrapper.innerHTML = '<button id="set-first" class="set-item chosen">first</button><button id="set-second" class="set-item">second</button>';
    document.body.append(wrapper);
  });
  try {
    const cases = [
      ["page.locator('.set-item').and(page.locator('.chosen'))", page.locator('.set-item').and(page.locator('.chosen'))],
      ["page.locator('#set-second').or(page.locator('#set-first')).first()", page.locator('#set-second').or(page.locator('#set-first')).first()],
      ["page.locator('.set-item').or(page.locator('#set-first'))", page.locator('.set-item').or(page.locator('#set-first'))]
    ];
    for (const [expression, real] of cases) {
      const actual = await page.evaluate(expr => {
        const result = DI.validate.resolve('playwright', expr);
        return { ids: result.elements.map(node => node.id), error: result.error };
      }, expression);
      assert.equal(actual.error, null, expression);
      assert.deepEqual(actual.ids, await real.evaluateAll(nodes => nodes.map(node => node.id)), expression);
    }
  } finally { await root.evaluate(node => node.remove()); }
});

test('validate: has and hasNot filter relative descendants', async () => {
  const root = page.locator('#has-filter-fixture');
  await page.evaluate(() => {
    const wrapper = document.createElement('div');
    wrapper.id = 'has-filter-fixture';
    wrapper.innerHTML = '<section id="has-first" class="has-card"><span class="has-child">yes</span></section><section id="has-second" class="has-card"><span>no</span></section>';
    document.body.append(wrapper);
  });
  try {
    const cases = [
      ["page.locator('.has-card').filter({ has: page.locator('.has-child') })", page.locator('.has-card').filter({ has: page.locator('.has-child') })],
      ["page.locator('.has-card').filter({ hasNot: page.locator('.has-child') })", page.locator('.has-card').filter({ hasNot: page.locator('.has-child') })]
    ];
    for (const [expression, real] of cases) {
      const actual = await page.evaluate(expr => {
        const result = DI.validate.resolve('playwright', expr);
        return { ids: result.elements.map(node => node.id), error: result.error };
      }, expression);
      assert.equal(actual.error, null, expression);
      assert.deepEqual(actual.ids, await real.evaluateAll(nodes => nodes.map(node => node.id)), expression);
    }
  } finally { await root.evaluate(node => node.remove()); }
});

test('validate: contentFrame enters the selected iframe and rejects unsupported nested frame operands', async () => {
  const result = await page.evaluate(() => {
    const expression = "page.locator('#frame').contentFrame().locator('#inner')";
    const valid = DI.validate.resolve('playwright', expression);
    const invalid = DI.validate.resolve('playwright', "page.locator('body').filter({ has: page.frameLocator('#frame').locator('#inner') })");
    return { ids: valid.elements.map(node => node.id), error: valid.error, invalidCount: invalid.elements.length, invalidError: invalid.error };
  });
  assert.equal(result.error, null);
  assert.deepEqual(result.ids, ['inner']);
  assert.equal(result.invalidCount, 0);
  assert.ok(result.invalidError);
});

test('validate: malformed nested locator operands fail closed', async () => {
  const expressions = [
    "page.locator('button').and(page.locator('#save')",
    "page.locator('button').or(page.locator('#save'), page.locator('#link'))",
    "page.locator('button').filter({ has: page.locator('#save')",
    "page.locator('button').filter({ hasNot: notALocator })",
    "page.locator('#frame').contentFrame('unexpected').locator('#inner')"
  ];
  const results = await page.evaluate(cases => cases.map(expr => {
    const result = DI.validate.resolve('playwright', expr);
    return { count: result.elements.length, error: result.error };
  }), expressions);
  for (const [index, result] of results.entries()) {
    assert.equal(result.count, 0, expressions[index]);
    assert.ok(result.error, expressions[index]);
  }
});

test('validate: within resolves relative positions per parent and stays tester-only', async () => {
  await page.evaluate(() => {
    const wrapper = document.createElement('div');
    wrapper.id = 'within-fixture';
    wrapper.innerHTML = '<section class="within-parent"><b id="w1" class="within-child"></b><b id="w2" class="within-child"></b></section><section class="within-parent"><b id="w3" class="within-child"></b><b id="w4" class="within-child"></b></section>';
    document.body.append(wrapper);
  });
  try {
    const cases = [
      ["page.locator('.within-child').nth(1).within(page.locator('.within-parent'))", page.locator('.within-child').nth(1).within(page.locator('.within-parent'))],
      ["page.locator('.within-child').within(page.locator('.within-parent')).first()", page.locator('.within-child').within(page.locator('.within-parent')).first()]
    ];
    for (const [expression, real] of cases) {
      const actual = await page.evaluate(expr => {
        const result = DI.validate.resolve('playwright', expr);
        let actionError = false;
        try { DI.validate.resolvePlaywright(expr); } catch (_) { actionError = true; }
        return { ids: result.elements.map(node => node.id), error: result.error, actionError };
      }, expression);
      assert.equal(actual.error, null);
      assert.deepEqual(actual.ids, await real.evaluateAll(nodes => nodes.map(node => node.id)));
      assert.ok(actual.actionError);
    }
    const invalid = ["page.locator('b').within(notALocator)", "page.locator('b').within(page.frameLocator('#frame').locator('b'))", "page.locator('b').within(page.locator('section')", "page.locator('b').within(page.locator('section'), page.locator('div'))"];
    const results = await page.evaluate(expressions => expressions.map(expr => DI.validate.resolve('playwright', expr)), invalid);
    for (const result of results) { assert.ok(result.error); assert.equal(result.elements.length, 0); }
  } finally { await page.locator('#within-fixture').evaluate(node => node.remove()); }
});

test('validate: getByLabel respects accessible label precedence', async () => {
  await page.evaluate(() => {
    const wrapper = document.createElement('div');
    wrapper.id = 'label-precedence-fixture';
    wrapper.innerHTML = '<label for="label-override">Original label</label><input id="label-override" aria-label="Override label"><span id="label-ref">Reference label</span><input id="label-reference" aria-label="Override label" aria-labelledby="label-ref"><label for="label-button">Native button label</label><button id="label-button"></button>';
    document.body.append(wrapper);
  });
  try {
    for (const name of ['Original label', 'Override label', 'Reference label', 'Native button label']) {
      const actual = await page.evaluate(name => {
        const result = DI.validate.resolve('playwright', `page.getByLabel(${JSON.stringify(name)})`);
        return { ids: result.elements.map(node => node.id), error: result.error };
      }, name);
      assert.equal(actual.error, null);
      assert.deepEqual(actual.ids, await page.getByLabel(name).evaluateAll(nodes => nodes.map(node => node.id)), name);
    }
  } finally { await page.locator('#label-precedence-fixture').evaluate(node => node.remove()); }
});

test('validate: text locators match displayed button input values', async () => {
  await page.evaluate(() => {
    const fixture = document.createElement('div');
    fixture.id = 'text-input-fixture';
    fixture.innerHTML = '<section id="text-input-parent">Before <input id="text-input-button" type="button" value="Old label"> After <input id="text-input-submit" type="submit" value="Submit label"><input id="text-input-reset" type="reset" value="Reset label"><input id="text-input-editable" value="Editable label"></section>';
    document.body.append(fixture);
    document.querySelector('#text-input-button').value = 'New label';
  });
  try {
    const cases = [
      ["page.getByText('New label')", page.getByText('New label')],
      ["page.getByText(/Submit label/)", page.getByText(/Submit label/)],
      ["page.getByText('Reset label', { exact: true })", page.getByText('Reset label', { exact: true })],
      ["page.getByText('Before New label After')", page.getByText('Before New label After')],
      ["page.getByText('Editable label')", page.getByText('Editable label')],
      ["page.locator('text=New label')", page.locator('text=New label')]
    ];
    for (const [expression, real] of cases) {
      const actual = await page.evaluate(expr => {
        const result = DI.validate.resolve('playwright', expr);
        return { ids: result.elements.map(node => node.id), error: result.error };
      }, expression);
      assert.equal(actual.error, null, expression);
      assert.deepEqual(actual.ids, await real.evaluateAll(nodes => nodes.map(node => node.id)), expression);
    }
  } finally { await page.locator('#text-input-fixture').evaluate(node => node.remove()); }
});
