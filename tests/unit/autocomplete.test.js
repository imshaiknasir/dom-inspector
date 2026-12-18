'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { ROOT, launchBrowser } = require('../helpers/harness');
require('../../src/panel/autocomplete.js');
const suggest = globalThis.DIPanel.autocompleteSuggestions;

test('suggests XPath attributes, escaping both kinds of quotes and withholding sensitive values', () => {
  const options = suggest('//*[@', 5, [{ name: 'title', value: `John's "book"` }, { name: 'password', value: null }]);
  assert.equal(options[0].insert, `title=concat('John', "'", 's "book"')]`);
  assert.equal(options[1].insert, 'title]');
  assert.equal(options[2].insert, 'password]');
  assert.equal(options.length, 3);
});

test('filters CSS attribute names and escapes values', () => {
  const input = 'div[da]';
  const options = suggest(input, 6, [{ name: 'data-id', value: 'a"b\\c' }, { name: 'title', value: 'x' }]);
  assert.deepEqual(options.map(x => x.insert), ['data-id="a\\"b\\\\c"]', 'data-id]']);
  assert.equal(input.slice(0, options[0].start) + options[0].insert + input.slice(options[0].end), 'div[data-id="a\\"b\\\\c"]');
});

test('combobox accepts keyboard and mouse selections and clears on selection change', async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.setContent('<input id="di-input"><div id="di-suggestions" hidden></div>');
    await page.addScriptTag({ path: path.join(ROOT, 'src/panel/autocomplete.js') });
    await page.evaluate(() => { window.controller = DIPanel.initAutocomplete(); controller.setSelection({ insights: { attributes: [{name: 'id', value: 'submit'}] } }); });
    const input = page.locator('#di-input');
    await input.fill('//*[@');
    assert.equal(await input.getAttribute('aria-expanded'), 'true');
    await page.evaluate(() => controller.setEnabled(false));
    assert.equal(await input.getAttribute('aria-expanded'), 'false');
    await input.fill('//*[@i');
    assert.equal(await input.getAttribute('aria-expanded'), 'false');
    await page.evaluate(() => controller.setEnabled(true));
    await input.fill('//*[@');
    await input.press('ArrowDown');
    assert.equal(await input.getAttribute('aria-activedescendant'), 'di-suggestions-option-0');
    await input.press('Enter');
    assert.equal(await input.inputValue(), "//*[@id='submit']");
    await input.fill('[');
    await page.getByRole('option', { name: 'id', exact: true }).click();
    assert.equal(await input.inputValue(), '[id]');
    await input.fill('[');
    await page.evaluate(() => controller.setSelection(null));
    assert.equal(await input.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('#di-suggestions').isHidden(), true);
  } finally { await browser.close(); }
});

test('replaces an attribute suffix at the caret and never suggests sensitive values', () => {
  const input = '//*[@tiTle]';
  const attrs = [{name: 'title', value: 'hello'}, {name: 'data-token', value: 'secret'}];
  const result = suggest(input, 7, attrs)[0];
  assert.equal(input.slice(0, result.start) + result.insert + input.slice(result.end), "//*[@title='hello']");
  const secret = suggest('//*[@', 5, attrs).filter(option => option.label.startsWith('@data-token'));
  assert.deepEqual(secret.map(option => option.insert), ['data-token]']);
  assert.deepEqual(suggest('//*[@title="x"]', 7, attrs), []);
});
