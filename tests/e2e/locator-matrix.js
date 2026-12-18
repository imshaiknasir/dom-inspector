'use strict';

const { expect, test } = require('@playwright/test');

// Duplicate labels, outside matches and siblings make count-only checks unsafe.
const html = `<!doctype html>
<h1 id="heading">Hello</h1>
<button id="literal">Example .filter({hasText: 'hello'})</button>
<button id="target">Example .getByRole('heading')</button>
<h2 id="decoy">Other heading</h2>
<p id="literal-label">Example .getByLabel('Search')</p>
<label for="search">Search</label><input id="search">
<p id="literal-regex">Example .getByText(/Hello/i)</p>
<p id="literal-frame">Example .frameLocator('#inner')</p>
<button id="options" aria-label="Option checked: true, name: /wrong/, exact: true">Options</button>
<div id="css-locator" data-code=".locator('#decoy')"></div>
<div id="css-filter" data-code=".filter({hasText: 'hello'})"></div>
<div id="css-role" data-code=".getByRole('heading')"></div>
<button id="outside" class="pick">Scoped choice</button>
<label for="inside">External label</label>
<section id="scope" aria-label="Cart"><button id="scoped" class="pick">Scoped choice</button><input id="inside"></section>
<article id="keep">Bob's &quot;hello&quot; <span id="one" class="marker">keep</span></article>
<article id="discard">Bob's &quot;hello&quot; <span id="two">discard</span></article>
<article id="other">Other <span id="three">keep</span></article>
<iframe id="inner" srcdoc="<button id='framed'>Scoped choice</button>"></iframe>`;

// Each arrow is both the real Playwright oracle and the source sent to Auto.
// No locator supplied by the extension or by a page is executed as JavaScript.
const cases = [
  [['target'], page => page.getByText("Example .getByRole('heading')", { exact: true })],
  [['literal-label'], page => page.getByText("Example .getByLabel('Search')", { exact: true })],
  [['literal'], page => page.getByText("Example .filter({hasText: 'hello'})", { exact: true })],
  [['literal-regex'], page => page.getByText("Example .getByText(/Hello/i)", { exact: true })],
  [['literal-frame'], page => page.getByText("Example .frameLocator('#inner')", { exact: true })],
  [['options'], page => page.getByRole('button', { name: 'Option checked: true, name: /wrong/, exact: true' })],
  [['css-locator'], page => page.locator("[data-code=\".locator('#decoy')\"]")],
  [['css-filter'], page => page.locator("[data-code=\".filter({hasText: 'hello'})\"]")],
  [['css-role'], page => page.locator("[data-code=\".getByRole('heading')\"]")],
  [['literal'], page => page.locator('button').filter({ hasText: "Example .filter({hasText: 'hello'})" })],
  [['scoped'], page => page.locator('#scope').getByText('Scoped choice')],
  [['scoped'], page => page.locator('#scope').getByRole('button')],
  [['scoped'], page => page.getByRole('region').getByText('Scoped choice')],
  [['scoped'], page => page.locator('#scope').locator('css=.pick')],
  [['two'], page => page.locator('article').nth(1).locator('span')],
  [['keep'], page => page.locator('article').filter({ hasText: 'hello' }).filter({ hasText: 'keep' })],
  [['one', 'two'], page => page.locator('article').filter({ hasText: 'hello' }).locator('span')],
  [['discard', 'keep'], page => page.locator('article').filter({ hasText: "Bob's \"hello\"" })],
  [['discard'], page => page.locator('article').filter({ hasText: 'Bob\'s "hello"' }).last()],
  [['scoped'], page => page.locator('#scope').getByRole('button').filter({ hasText: 'Scoped choice' })],
  [['keep'], page => page.locator('article').filter({ hasText: /HELLO/i, hasNotText: 'discard' })],
  [['framed'], page => page.frameLocator('#inner').getByRole('button')],
  [['search'], page => page.getByLabel('Search')],
  [['outside', 'scoped'], page => page.getByText('Scoped choice', { exact: true })],
  [[], page => page.locator('#scope').locator('body button')],
  [['inside'], page => page.locator('#scope').getByLabel('External label')],
  [['scoped'], page => page.getByRole('button').and(page.locator('#scoped'))],
  [['outside', 'scoped'], page => page.locator('#scoped').or(page.locator('#outside'))],
  [['keep'], page => page.locator('article').filter({ has: page.locator('.marker') })],
  [['framed'], page => page.locator('#inner').contentFrame().getByRole('button')],
  [['outside'], page => page.locator('#scoped').or(page.locator('#outside')).first()],
  [['three', 'two'], page => page.locator('article').filter({ hasNot: page.locator('.marker') }).locator('span')],
  [['two'], page => page.locator('article').filter({ has: page.getByText('discard') }).getByText('discard')],
  [[], page => page.locator('article').filter({ hasText: 'discard' }).locator('css=body span')],
  [['discard'], page => page.locator('article').filter({ has: page.locator('span').getByText('discard') })],
  [['two'], page => page.locator('#two').getByText('discard')],
  [['scoped'], page => page.locator('#scoped').locator(':scope')],
  [[], page => page.locator('#search').getByLabel('Search')],
  [['two'], page => page.locator('article').nth(1).locator('css=span')],
  [['discard'], page => page.locator('article').and(page.locator('#discard')).or(page.locator('#discard'))]
];

async function verifyMatrix(panel, fixture) {
  const run = async value => {
    await panel.evaluate(value => {
      const input = document.getElementById('di-input');
      document.getElementById('di-type').value = 'auto';
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('di-result').textContent = 'Checking…';
      document.getElementById('di-test').click();
    }, value);
    const result = panel.locator('#di-result');
    await expect(result).not.toHaveText('Checking…');
    return result.innerText();
  };
  const highlights = async () => {
    const ids = await Promise.all(fixture.frames().map(frame => frame.evaluate(() =>
      [...document.querySelectorAll('*')].filter(node => node.style.outlineOffset === '1px' &&
        node.style.outline.includes('255, 90, 31')).map(node => node.id))));
    return ids.flat().sort();
  };
  const results = [];
  for (const [ids, make] of cases) {
    const source = make.toString();
    const expr = source.slice(source.indexOf('=>') + 2).trim();
    await test.step(expr, async () => {
      const oracle = make(fixture);
      const count = await oracle.count();
      const expected = await oracle.evaluateAll(nodes => nodes.map(node => node.id).sort());
      expect(expected, expr).toEqual(ids);
      expect(expected).toHaveLength(count);
      const status = await run(expr);
      const actual = await highlights();
      const message = count ? 'Valid PLAYWRIGHT: ' + count + (count === 1 ? ' match ·' : ' matches ·') : '0 matches';
      expect(status, expr).toContain(message);
      expect(actual, expr).toEqual(expected);
      results.push({ expr, count, expected, status, actual });
    });
  }
  for (const expr of ["page.locator('#scope').unknown()", "page.locator('article').filter({has: variable})",
    "page.locator('article').filter({has: page.frameLocator('#inner').getByRole('button')})"]) {
    await run("page.locator('#target')");
    expect(await highlights()).toEqual(['target']);
    const status = await run(expr);
    const actual = await highlights();
    expect(status).toMatch(/Invalid PLAYWRIGHT locator: .*unsupported/i);
    expect(actual).toEqual([]);
    results.push({ expr, rejected: true, status, actual });
  }
  await test.info().attach('locator-matrix.json', {
    contentType: 'application/json', body: JSON.stringify(results, null, 2)
  });
  return results;
}

module.exports = { html, verifyMatrix };
