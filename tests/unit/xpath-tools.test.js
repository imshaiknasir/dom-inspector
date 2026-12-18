'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../../src/panel/maintenance.js');

test('builds ASCII case-insensitive XPath literals without injecting XPath', () => {
  assert.equal(DIPanel.caseInsensitiveXPath('SAVE'), "//*[translate(string(.), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz') = 'save']");
  assert.ok(DIPanel.caseInsensitiveXPath(`It's "OK"`).includes(`concat('it', "'", 's "ok"')`));
  assert.ok(DIPanel.caseInsensitiveXPath("'] | //* | //x['").includes(`"'] | //* | //x['"`));
  assert.throws(() => DIPanel.caseInsensitiveXPath(''), /non-empty/);
  assert.throws(() => DIPanel.caseInsensitiveXPath('a\x00b'), /control/);
});

test('reports XPath stability heuristics without treating quoted positions as predicates', () => {
  assert.match(DIPanel.xpathStabilityAdvice('/html/body/div[2]').join(' '), /Absolute paths/);
  assert.match(DIPanel.xpathStabilityAdvice('/html/body/div[2]').join(' '), /Positional/);
  assert.match(DIPanel.xpathStabilityAdvice("//*[@id='item123456']").join(' '), /generated identifier/);
  assert.doesNotMatch(DIPanel.xpathStabilityAdvice("//div[@title='[2]']").join(' '), /Positional/);
  assert.match(DIPanel.xpathStabilityAdvice('//button[text()="Save"]').join(' '), /localization/);
});
