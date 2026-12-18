'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { ROOT, launchBrowser, openFixture } = require('../helpers/harness');

let browser;
let page;

const installActionHelper = async (tab) => tab.evaluate(() => {
  window.performAction = (kind, type, value, text) => {
    const token = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    DIPanel.pageAction(kind, type, value, '', false, undefined, token);
    return DIPanel.pageAction(kind, type, value, text, true, undefined, token);
  };
});

before(async () => {
  browser = await launchBrowser();
  page = await openFixture(browser, 'fixture.html');
  await page.addScriptTag({ path: path.join(ROOT, 'src/panel/panel-actions.js') });
  await installActionHelper(page);
});

after(async () => { if (browser) await browser.close(); });

test('panel actions: resolves CSS without performing by default', async () => {
  const out = await page.evaluate(() => DIPanel.pageAction('click', 'css', '#save', '', false));
  assert.equal(out.matched, 1);
  assert.equal(out.tag, 'button');
  assert.equal(out.typable, false);
  assert.equal(out.performed, false);
  assert.equal(out.error, null);
});

test('panel actions: click performs on the resolved element', async () => {
  const out = await page.evaluate(() => {
    const el = document.getElementById('save');
    let clicks = 0;
    el.addEventListener('click', () => { clicks += 1; });
    const result = performAction('click', 'css', '#save', '');
    return { result, clicks };
  });
  assert.equal(out.result.matched, 1);
  assert.equal(out.result.performed, true);
  assert.equal(out.clicks, 1);
});

test('panel actions: hover dispatches mouse events', async () => {
  const out = await page.evaluate(() => {
    const el = document.getElementById('link');
    let hovers = 0;
    el.addEventListener('mouseover', () => { hovers += 1; });
    const result = performAction('hover', 'css', '#link', '');
    return { result, hovers };
  });
  assert.equal(out.result.performed, true);
  assert.equal(out.hovers, 1);
});

test('panel actions: type fills text fields and rejects buttons', async () => {
  const out = await page.evaluate(() => {
    const input = document.getElementById('email');
    input.value = '';
    const typed = performAction('type', 'css', '#email', 'hello@example.com');
    const button = performAction('type', 'css', '#save', 'nope');
    return { typed, value: input.value, button };
  });
  assert.equal(out.typed.typable, true);
  assert.equal(out.typed.performed, true);
  assert.equal(out.value, 'hello@example.com');
  assert.equal(out.button.performed, false);
  assert.match(out.button.error, /not a text field/i);
});

test('panel actions: Playwright, XPath, shadow and iframe locators resolve', async () => {
  const out = await page.evaluate(() => ({
    playwright: DIPanel.pageAction('click', 'playwright', "page.getByTestId('save-btn')", '', false),
    xpath: DIPanel.pageAction('click', 'xpath', "//button[@id='save']", '', false),
    shadow: DIPanel.pageAction('click', 'css', '#shadowbtn', '', false),
    iframe: DIPanel.pageAction('click', 'css', '#inner', '', false),
    frameLocator: DIPanel.pageAction('click', 'playwright', "page.frameLocator('#frame').getByTestId('inner-btn')", '', false),
    auto: DIPanel.pageAction('click', 'auto', '//button[@id="save"]', '', false)
  }));
  assert.equal(out.playwright.matched, 1);
  assert.equal(out.xpath.matched, 1);
  assert.equal(out.shadow.matched, 1);
  assert.equal(out.shadow.tag, 'button');
  assert.equal(out.iframe.matched, 1);
  assert.equal(out.iframe.tag, 'button');
  assert.equal(out.frameLocator.matched, 1);
  assert.equal(out.frameLocator.text, 'Inside');
  assert.equal(out.auto.matched, 1);
});

test('panel actions: invalid selectors report an error', async () => {
  const out = await page.evaluate(() => DIPanel.pageAction('click', 'css', 'div[', '', false));
  assert.equal(out.matched, 0);
  assert.ok(out.error);
  assert.equal(out.performed, false);
});

test('panel actions: auto mode recognises a bare locator() expression', async () => {
  const out = await page.evaluate(() => DIPanel.pageAction('click', 'auto', "locator('#save')", '', false));
  assert.equal(out.matched, 1);
  assert.equal(out.tag, 'button');
  assert.equal(out.error, null);
});

test('panel actions: chained shadow locator targets the inner element', async () => {
  const out = await page.evaluate(() =>
    DIPanel.pageAction('click', 'playwright', "page.locator('#host').locator('#shadowbtn')", '', false)
  );
  assert.equal(out.matched, 1);
  assert.equal(out.tag, 'button');
  assert.equal(out.text, 'Shadow action');
});

test('panel actions: first/last/filter modifiers narrow the match set', async () => {
  const out = await page.evaluate(() => ({
    first: DIPanel.pageAction('click', 'playwright', "page.locator('.rowbtn').first()", '', false),
    last: DIPanel.pageAction('click', 'playwright', "page.locator('.rowbtn').last()", '', false),
    filtered: DIPanel.pageAction('click', 'playwright', "page.locator('.rowbtn').filter({ hasText: 'No such text' })", '', false)
  }));
  assert.equal(out.first.matched, 1);
  assert.equal(out.last.matched, 1);
  assert.equal(out.filtered.matched, 0);
});

test('panel actions: text and attribute matching is case-insensitive unless exact', async () => {
  const out = await page.evaluate(() => ({
    text: DIPanel.pageAction('click', 'playwright', "page.getByText('SAVE CHANGES')", '', false),
    textExact: DIPanel.pageAction('click', 'playwright', "page.getByText('SAVE CHANGES', { exact: true })", '', false),
    placeholder: DIPanel.pageAction('click', 'playwright', "page.getByPlaceholder('YOU@EXAMPLE')", '', false),
    placeholderExact: DIPanel.pageAction('click', 'playwright', "page.getByPlaceholder('you@example', { exact: true })", '', false),
    label: DIPanel.pageAction('click', 'playwright', "page.getByLabel('EMAIL ADDRESS')", '', false)
  }));
  assert.equal(out.text.matched, 1);
  assert.equal(out.textExact.matched, 0);
  assert.equal(out.placeholder.matched, 1);
  assert.equal(out.placeholderExact.matched, 0);
  assert.equal(out.label.matched, 1);
});

test('panel actions: Playwright name, role and test-id semantics match the generator', async () => {
  const out = await page.evaluate(() => {
    const submit = document.createElement('input');
    submit.type = 'submit';
    submit.value = 'Send';
    const label = document.createElement('span');
    label.id = 'lbl-dyn';
    label.textContent = 'Labelled target';
    const labelled = document.createElement('button');
    labelled.setAttribute('aria-labelledby', 'lbl-dyn');
    const region = document.createElement('section');
    const legacy = document.createElement('span');
    legacy.setAttribute('data-test-id', 'legacy');
    const modern = document.createElement('span');
    modern.setAttribute('data-testid', 'modern');
    document.body.append(submit, label, labelled, region, legacy, modern);
    const result = {
      submit: DIPanel.pageAction('click', 'playwright', "page.getByRole('button', { name: 'Send' })", '', false),
      labelled: DIPanel.pageAction('click', 'playwright', "page.getByLabel('Labelled target')", '', false),
      region: DIPanel.pageAction('click', 'playwright', "page.getByRole('region')", '', false),
      legacy: DIPanel.pageAction('click', 'playwright', "page.getByTestId('legacy')", '', false),
      modern: DIPanel.pageAction('click', 'playwright', "page.getByTestId('modern')", '', false)
    };
    for (const node of [submit, label, labelled, region, legacy, modern]) node.remove();
    return result;
  });
  assert.equal(out.submit.matched, 1);
  assert.equal(out.labelled.matched, 1);
  assert.equal(out.region.matched, 0);
  assert.equal(out.legacy.matched, 0);
  assert.equal(out.modern.matched, 1);
});

test('panel actions: refuse hidden and disabled targets', async () => {
  const local = await browser.newPage();
  try {
    await local.setContent(`<!doctype html><html><body>
      <button id="hidden" style="display:none">Hidden</button>
      <button id="disabled" disabled>Disabled</button>
      <button id="aria-disabled" aria-disabled="true">Aria</button>
      <input id="disabled-input" disabled>
      <input id="aria-input" aria-disabled="true">
      <input id="checkbox" type="checkbox">
      <input id="number" type="number">
    </body></html>`);
    await local.addScriptTag({ path: path.join(ROOT, 'src/panel/panel-actions.js') });
    await installActionHelper(local);
    const out = await local.evaluate(() => ({
      hidden: performAction('click', 'css', '#hidden', ''),
      disabled: performAction('click', 'css', '#disabled', ''),
      aria: performAction('click', 'css', '#aria-disabled', ''),
      hover: performAction('hover', 'css', '#disabled', ''),
      type: performAction('type', 'css', '#disabled-input', 'text'),
      ariaInput: performAction('type', 'css', '#aria-input', 'text'),
      checkbox: performAction('type', 'css', '#checkbox', 'yes'),
      number: performAction('type', 'css', '#number', '5')
    }));
    assert.deepEqual(
      { hidden: [out.hidden.performed, out.hidden.error], disabled: [out.disabled.performed, out.disabled.error] },
      { hidden: [false, 'Element is not visible'], disabled: [false, 'Element is disabled'] }
    );
    assert.deepEqual([out.aria.performed, out.aria.error], [false, 'Element is disabled']);
    assert.deepEqual([out.hover.performed, out.hover.error], [false, 'Element is disabled']);
    assert.deepEqual([out.type.performed, out.type.error], [false, 'Element is not editable']);
    assert.deepEqual([out.ariaInput.performed, out.ariaInput.error], [false, 'Element is not editable']);
    assert.deepEqual([out.checkbox.performed, out.checkbox.error], [false, 'Element is not a text field']);
    assert.deepEqual([out.number.performed, out.number.error], [true, null]);
  } finally {
    await local.close();
  }
});

test('panel actions: reject unsafe regexes and accept anchored repetitions', async () => {
  const out = await page.evaluate(() => [
    DIPanel.pageAction('click', 'playwright', "page.getByRole('button', { name: /(a+)+$/ })", '', false).matched,
    DIPanel.pageAction('click', 'playwright', "page.getByRole('button', { name: /^Save.*/ })", '', false).matched
  ]);
  assert.deepEqual(out, [0, 1]);
});

test('panel actions: prefer the content resolver and never fall back after its errors', async () => {
  const out = await page.evaluate(() => {
    const previous = globalThis.DI;
    let calls = 0;
    globalThis.DI = { validate: { resolvePlaywright(value, doc) {
      calls++;
      if (value.includes('invalid')) throw new Error('Unsupported locator');
      return [doc.getElementById('save')];
    } } };
    try {
      const ok = DIPanel.pageAction('click', 'playwright', 'page.getByText("getByRole(heading)")', '', false);
      const bad = DIPanel.pageAction('click', 'playwright', 'page.getByText("invalid")', '', true);
      return { ok, bad, calls };
    } finally { globalThis.DI = previous; }
  });
  assert.equal(out.calls, 2);
  assert.equal(out.ok.tag, 'button');
  assert.equal(out.bad.performed, false);
  assert.equal(out.bad.error, 'Unsupported locator');
});

test('panel actions: reject method-like literals if the content resolver is unavailable', async () => {
  const out = await page.evaluate(() => {
    const previous = globalThis.DI;
    delete globalThis.DI;
    try { return DIPanel.pageAction('click', 'playwright', `page.getByText(".getByRole('heading')")`, '', true); }
    finally { globalThis.DI = previous; }
  });
  assert.equal(out.performed, false);
  assert.match(out.error, /requires the content-script resolver/);
});

test('panel actions: quoted method text targets the intended element and ambiguous Playwright actions are refused', async () => {
  const out = await page.evaluate(() => {
    const container = document.createElement('div');
    container.innerHTML = '<h1>Unrelated heading</h1><button id="di-test-text"></button><button class="di-ambiguous">One</button><button class="di-ambiguous">Two</button>';
    document.body.appendChild(container);
    const target = container.querySelector('#di-test-text');
    target.textContent = ".getByRole('heading')";
    let textClicks = 0, headingClicks = 0, ambiguousClicks = 0;
    target.addEventListener('click', () => textClicks++);
    container.querySelector('h1').addEventListener('click', () => headingClicks++);
    container.querySelectorAll('.di-ambiguous').forEach(node => node.addEventListener('click', () => ambiguousClicks++));
    try {
      const text = performAction('click', 'playwright', `page.getByText(".getByRole('heading')", { exact: true })`, '');
      const probe = DIPanel.pageAction('click', 'playwright', "page.locator('.di-ambiguous')", '', false);
      const action = performAction('click', 'playwright', "page.locator('.di-ambiguous')", '');
      return { text, probe, action, textClicks, headingClicks, ambiguousClicks };
    } finally { container.remove(); }
  });
  assert.equal(out.text.performed, true);
  assert.equal(out.textClicks, 1);
  assert.equal(out.headingClicks, 0);
  assert.equal(out.probe.matched, 2);
  assert.equal(out.probe.error, null);
  assert.equal(out.action.matched, 2);
  assert.equal(out.action.performed, false);
  assert.match(out.action.error, /matched 2 elements/);
  assert.equal(out.ambiguousClicks, 0);
});

test('panel actions: a probed token permits one action and cannot be replayed', async () => {
  const out = await page.evaluate(() => {
    const el = document.createElement('button');
    el.id = 'di-token-success';
    document.body.append(el);
    let clicks = 0;
    el.addEventListener('click', () => clicks++);
    const token = crypto.randomUUID();
    try {
      const probe = DIPanel.pageAction('click', 'css', '#di-token-success', '', false, undefined, token);
      const action = DIPanel.pageAction('click', 'css', '#di-token-success', '', true, undefined, token);
      const replay = DIPanel.pageAction('click', 'css', '#di-token-success', '', true, undefined, token);
      return { probe, action, replay, clicks };
    } finally { el.remove(); }
  });
  assert.equal(out.probe.matched, 1);
  assert.equal(out.probe.performed, false);
  assert.equal(out.action.performed, true);
  assert.equal(out.replay.performed, false);
  assert.ok(out.replay.error);
  assert.equal(out.clicks, 1);
});

test('panel actions: reject a clone replacing the probed target', async () => {
  const out = await page.evaluate(() => {
    const el = document.createElement('button');
    el.id = 'di-token-clone';
    document.body.append(el);
    let clicks = 0;
    const token = crypto.randomUUID();
    try {
      const probe = DIPanel.pageAction('click', 'css', '#di-token-clone', '', false, undefined, token);
      const clone = el.cloneNode(true);
      clone.addEventListener('click', () => clicks++);
      el.replaceWith(clone);
      const action = DIPanel.pageAction('click', 'css', '#di-token-clone', '', true, undefined, token);
      clone.remove();
      return { probe, action, clicks };
    } finally { el.remove(); }
  });
  assert.equal(out.probe.matched, 1);
  assert.equal(out.action.performed, false);
  assert.ok(out.action.error);
  assert.equal(out.clicks, 0);
});

test('panel actions: reject ambiguity introduced after the probe', async () => {
  const out = await page.evaluate(() => {
    const container = document.createElement('div');
    container.innerHTML = '<button class="di-token-ambiguous">One</button>';
    document.body.append(container);
    let clicks = 0;
    container.addEventListener('click', () => clicks++);
    const token = crypto.randomUUID();
    try {
      const probe = DIPanel.pageAction('click', 'css', '.di-token-ambiguous', '', false, undefined, token);
      container.insertAdjacentHTML('beforeend', '<button class="di-token-ambiguous">Two</button>');
      const action = DIPanel.pageAction('click', 'css', '.di-token-ambiguous', '', true, undefined, token);
      return { probe, action, clicks };
    } finally { container.remove(); }
  });
  assert.equal(out.probe.matched, 1);
  assert.equal(out.action.matched, 2);
  assert.equal(out.action.performed, false);
  assert.ok(out.action.error);
  assert.equal(out.clicks, 0);
});

test('panel actions: reject a target adopted into another document', async () => {
  const out = await page.evaluate(() => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const el = document.createElement('button');
    el.id = 'di-token-adopted';
    document.body.append(el);
    let clicks = 0;
    el.addEventListener('click', () => clicks++);
    const token = crypto.randomUUID();
    try {
      const probe = DIPanel.pageAction('click', 'css', '#di-token-adopted', '', false, undefined, token);
      frame.contentDocument.body.append(el);
      const action = DIPanel.pageAction('click', 'css', '#di-token-adopted', '', true, undefined, token);
      return { probe, action, clicks, adopted: el.ownerDocument === frame.contentDocument };
    } finally { el.remove(); frame.remove(); }
  });
  assert.equal(out.probe.matched, 1);
  assert.equal(out.adopted, true);
  assert.equal(out.action.performed, false);
  assert.ok(out.action.error);
  assert.equal(out.clicks, 0);
});

test('panel actions: reject typing when focus replaces the probed target', async () => {
  const out = await page.evaluate(() => {
    const input = document.createElement('input');
    input.id = 'di-token-focus';
    document.body.append(input);
    let replacement;
    input.addEventListener('focus', () => {
      replacement = input.cloneNode();
      input.replaceWith(replacement);
    }, { once: true });
    const token = crypto.randomUUID();
    try {
      const probe = DIPanel.pageAction('type', 'css', '#di-token-focus', 'new value', false, undefined, token);
      const action = DIPanel.pageAction('type', 'css', '#di-token-focus', 'new value', true, undefined, token);
      return { probe, action, originalValue: input.value, replacementValue: replacement && replacement.value };
    } finally { input.remove(); if (replacement) replacement.remove(); }
  });
  assert.equal(out.probe.matched, 1);
  assert.equal(out.action.performed, false);
  assert.ok(out.action.error);
  assert.equal(out.originalValue, '');
  assert.equal(out.replacementValue, '');
});

test('panel actions: missing probe, hidden embedding frame and interrupted hover fail safely', async () => {
  const out = await page.evaluate(() => {
    const host = document.createElement('div');
    host.innerHTML = '<iframe hidden></iframe><button id="interrupt">Hover</button>';
    document.body.append(host);
    try {
      const frame = host.querySelector('iframe');
      frame.contentDocument.body.innerHTML = '<button id="invisible-child">Hidden</button>';
      const button = host.querySelector('button');
      const events = [];
      for (const name of ['click', 'mouseover', 'mouseenter', 'mousemove']) {
        button.addEventListener(name, () => {
          events.push(name);
          button.remove();
        });
      }
      const missing = DIPanel.pageAction('click', 'css', '#interrupt', '', true);
      const hidden = performAction('click', 'css', '#invisible-child', '');
      const hover = performAction('hover', 'css', '#interrupt', '');
      return { missing, hidden, hover, events };
    } finally { host.remove(); }
  });
  assert.equal(out.missing.performed, false);
  assert.equal(out.hidden.performed, false);
  assert.match(out.hidden.error, /not visible/);
  assert.equal(out.hover.partial, true);
  assert.equal(out.hover.performed, false);
  assert.deepEqual(out.events, ['mouseover']);
});

test('panel actions: stop typing if input replaces the target', async () => {
  const out = await page.evaluate(() => {
    const input = document.createElement('input');
    input.id = 'di-type-input-replace';
    document.body.append(input);
    const events = [];
    let clone;
    for (const name of ['input', 'change', 'keyup']) input.addEventListener(name, () => {
      events.push(name);
      if (name === 'input') { clone = input.cloneNode(); input.replaceWith(clone); }
    });
    const token = crypto.randomUUID();
    try {
      DIPanel.pageAction('type', 'css', '#di-type-input-replace', 'hello', false, undefined, token);
      const action = DIPanel.pageAction('type', 'css', '#di-type-input-replace', 'hello', true, undefined, token);
      return { action, events, value: input.value };
    } finally { input.remove(); if (clone) clone.remove(); }
  });
  assert.equal(out.action.performed, false);
  assert.equal(out.action.partial, true);
  assert.ok(out.action.error);
  assert.equal(out.value, 'hello');
  assert.deepEqual(out.events, ['input']);
});

test('panel actions: stop typing if change disconnects the target', async () => {
  const out = await page.evaluate(() => {
    const input = document.createElement('input');
    input.id = 'di-type-change-remove';
    document.body.append(input);
    const events = [];
    for (const name of ['input', 'change', 'keyup']) input.addEventListener(name, () => {
      events.push(name);
      if (name === 'change') input.remove();
    });
    const token = crypto.randomUUID();
    try {
      DIPanel.pageAction('type', 'css', '#di-type-change-remove', 'hello', false, undefined, token);
      const action = DIPanel.pageAction('type', 'css', '#di-type-change-remove', 'hello', true, undefined, token);
      return { action, events, value: input.value };
    } finally { input.remove(); }
  });
  assert.equal(out.action.performed, false);
  assert.equal(out.action.partial, true);
  assert.ok(out.action.error);
  assert.equal(out.value, 'hello');
  assert.deepEqual(out.events, ['input', 'change']);
});

test('panel actions: stop typing if input makes the locator ambiguous', async () => {
  const out = await page.evaluate(() => {
    const container = document.createElement('div');
    container.innerHTML = '<input class="di-type-ambiguous">';
    document.body.append(container);
    const input = container.firstElementChild;
    const events = [];
    for (const name of ['input', 'change', 'keyup']) input.addEventListener(name, () => {
      events.push(name);
      if (name === 'input') container.append(input.cloneNode());
    });
    const token = crypto.randomUUID();
    try {
      DIPanel.pageAction('type', 'css', '.di-type-ambiguous', 'hello', false, undefined, token);
      const action = DIPanel.pageAction('type', 'css', '.di-type-ambiguous', 'hello', true, undefined, token);
      return { action, events, value: input.value };
    } finally { container.remove(); }
  });
  assert.equal(out.action.performed, false);
  assert.equal(out.action.partial, true);
  assert.ok(out.action.error);
  assert.equal(out.value, 'hello');
  assert.deepEqual(out.events, ['input']);
});

test('panel actions: successful typing dispatches input, change and keyup in order', async () => {
  const out = await page.evaluate(() => {
    const input = document.createElement('input');
    input.id = 'di-type-events';
    document.body.append(input);
    const events = [];
    for (const name of ['input', 'change', 'keyup']) input.addEventListener(name, () => events.push(name));
    const token = crypto.randomUUID();
    try {
      const probe = DIPanel.pageAction('type', 'css', '#di-type-events', 'hello', false, undefined, token);
      const action = DIPanel.pageAction('type', 'css', '#di-type-events', 'hello', true, undefined, token);
      return { probe, action, events, value: input.value };
    } finally { input.remove(); }
  });
  assert.equal(out.probe.matched, 1);
  assert.equal(out.action.performed, true);
  assert.equal(out.value, 'hello');
  assert.deepEqual(out.events, ['input', 'change', 'keyup']);
});
