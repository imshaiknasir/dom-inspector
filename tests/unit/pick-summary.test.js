'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../../src/pick-summary.js');
const summary = globalThis.DIPickSummary;

test('history retains only one usable locator and its type and count', () => {
  const payload = {
    url: 'https://example.test/?token=private',
    element: { text: 'sensitive', accessibleName: 'private' },
    css: { best: { selector: '#save', count: 1, strategy: 'id' } },
    xpath: { best: { xpath: '//button', count: 2 } }
  };
  assert.deepEqual(summary.recent(payload), { value: '#save', type: 'css', count: 1 });
  assert.equal(summary.recent(null), undefined);
});

test('URL-like and long candidates are skipped in history without changing the live tester', () => {
  for (const selector of ['[href="https://example.test/"]', '[href="/?token=private"]',
    '[href="//example.test/private"]', '[src="file:///private"]', '[title="www.example.test"]', 'x'.repeat(1025)]) {
    const payload = { css: { best: { selector, count: 1 } } };
    assert.equal(summary.best(payload).value, selector);
    assert.equal(summary.recent(payload), undefined);
    payload.xpath = { best: { xpath: '//button', count: 1 } };
    assert.equal(summary.recent(payload).value, '//button');
  }
});
