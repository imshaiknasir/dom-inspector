'use strict';

/* Drives the content-script message bridge directly with a chrome stub. */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { ROOT, launchBrowser, injectGenerators, fixtureUrl } = require('../helpers/harness');

const PICKER = path.join(ROOT, 'src/content/picker.js');

let browser;
let page;
let child;

const installChromeStub = async (frame) => frame.evaluate(() => {
  window.__diListener = null;
  const stub = {
    runtime: {
      onMessage: {
        addListener(listener) { window.__diListener = listener; }
      },
      sendMessage(message) { (window.__diMessages ||= []).push(message); }
    }
  };
  Object.defineProperty(window, 'chrome', { value: stub, configurable: true });
});

const send = (frame, message) => frame.evaluate((value) => {
  const listener = window.__diListener;
  if (!listener) return { error: 'no listener' };
  const response = { called: false, value: null };
  const returned = listener(value, {}, (payload) => {
    response.called = true;
    response.value = payload;
  });
  return { returned: returned === true, response };
}, message);

before(async () => {
  browser = await launchBrowser();
  page = await browser.newPage();
  await page.goto(fixtureUrl());
  await injectGenerators(page);
  await installChromeStub(page);
  await page.addScriptTag({ path: PICKER });

  await page.waitForSelector('#frame');
  const handle = await page.$('#frame');
  child = await handle.contentFrame();
  await child.waitForSelector('#inner');
  await injectGenerators(child);
  await installChromeStub(child);
  await child.addScriptTag({ path: PICKER });
});

after(async () => { if (browser) await browser.close(); });

test('picker bridge: top frame answers ping, test and fix', async () => {
  const ping = await send(page, { type: 'DI_PING' });
  assert.equal(ping.returned, true);
  assert.equal(ping.response.value.ok, true);
  assert.equal(ping.response.value.picking, false);
  assert.match(ping.response.value.url, /fixture\.html$/);

  const tested = await send(page, { type: 'DI_TEST', locatorType: 'css', value: '#save' });
  assert.equal(tested.returned, true);
  assert.deepEqual(tested.response.value, { ok: true, type: 'css', count: 1, error: null });

  const fixed = await send(page, { type: 'DI_FIX', value: '#sav' });
  assert.equal(fixed.returned, true);
  assert.equal(fixed.response.value.ok, true);
  assert.equal(fixed.response.value.fixed, '#save');

  const batch = await send(page, { type: 'DI_FIX', values: ['#sav', '.nope-not-here'] });
  assert.equal(batch.response.value.ok, true);
  assert.equal(batch.response.value.results.length, 2);
  assert.equal(batch.response.value.results[1].ok, false);
});

test('picker bridge: unknown and clear messages behave', async () => {
  const unknown = await send(page, { type: 'DI_UNKNOWN' });
  assert.equal(unknown.returned, false);
  assert.equal(unknown.response.called, false);

  const cleared = await send(page, { type: 'DI_CLEAR' });
  assert.equal(cleared.returned, true);
  assert.deepEqual(cleared.response.value, { ok: true });
});

test('picker bridge: child frames stay silent unless allowFrames is set', async () => {
  const ping = await send(child, { type: 'DI_PING' });
  assert.equal(ping.returned, false);
  assert.equal(ping.response.called, false);

  const ignored = await send(child, { type: 'DI_TEST', locatorType: 'css', value: '#inner' });
  assert.notEqual(ignored.error, 'no listener');
  assert.equal(ignored.returned, false);
  assert.equal(ignored.response.called, false);

  const allowed = await send(child, { type: 'DI_TEST', locatorType: 'css', value: '#inner', allowFrames: true });
  assert.equal(allowed.returned, true);
  assert.equal(allowed.response.value.ok, true);
  assert.equal(allowed.response.value.count, 1);
});

test('picker bridge: start and stop toggle picking state', async () => {
  const started = await send(page, { type: 'DI_START' });
  assert.equal(started.returned, true);
  assert.equal(started.response.value.ok, true);
  assert.match(started.response.value.frame, /fixture\.html$/);

  const picking = await send(page, { type: 'DI_PING' });
  assert.equal(picking.response.value.picking, true);
  assert.equal(await page.evaluate(() => !!document.getElementById('di-picker-overlay')), true);

  const stopped = await send(page, { type: 'DI_STOP' });
  assert.equal(stopped.returned, true);
  assert.equal(stopped.response.value.ok, true);

  const idle = await send(page, { type: 'DI_PING' });
  assert.equal(idle.response.value.picking, false);
  assert.equal(await page.evaluate(() => !!document.getElementById('di-picker-overlay')), false);
});

test('picker bridge: session cleanup ignores a delayed stop after restart', async () => {
  await send(page, { type: 'DI_START', sessionId: 'first' });
  await send(child, { type: 'DI_START', sessionId: 'first' });
  await child.locator('#inner').click();
  const messages = await child.evaluate(() => window.__diMessages);
  assert.ok(messages.some((item) => item.type === 'DI_PICK_STOP_REQUEST' && item.sessionId === 'first'));
  await send(page, { type: 'DI_START', sessionId: 'second' });
  await send(page, { type: 'DI_STOP_SESSION', sessionId: 'first' });
  assert.equal((await send(page, { type: 'DI_PING' })).response.value.picking, true);
  await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  assert.equal((await send(page, { type: 'DI_PING' })).response.value.picking, false);
  assert.ok((await page.evaluate(() => window.__diMessages)).some((item) => item.type === 'DI_PICK_STOP_REQUEST' && item.sessionId === 'second' && item.reason === 'escape'));
});

test('picker bridge: reference picks finish even in continuous mode', async () => {
  await send(child, { type: 'DI_START', sessionId: 'reference', continuous: true, mode: 'reference' });
  await child.locator('#inner').click();
  const messages = await child.evaluate(() => window.__diMessages);
  assert.ok(messages.some((item) => item.type === 'DI_PICK_STOP_REQUEST' && item.sessionId === 'reference' && item.reason === 'reference'));
  assert.ok(messages.some((item) => item.type === 'DI_REFERENCE'));
  assert.equal(await child.evaluate(() => DI.picker.isActive()), false);
});

test('picker bridge: validation compares the live selected node by identity', async () => {
  await send(child, { type: 'DI_START', sessionId: 'identity' });
  await child.locator('#inner').click();
  const payload = await child.evaluate(() => window.__diMessages.filter((item) => item.type === 'DI_ELEMENT').at(-1).payload);
  assert.equal(typeof payload.pickId, 'string');
  const included = await send(page, { type: 'DI_TEST', locatorType: 'css', value: '#inner', pickId: payload.pickId });
  assert.equal(included.response.value.selection, 'included');
  const different = await send(page, { type: 'DI_TEST', locatorType: 'css', value: '#save', pickId: payload.pickId });
  assert.equal(different.response.value.selection, 'different');
  for (const value of ['#missing-element', '[']) {
    const none = await send(page, { type: 'DI_TEST', locatorType: 'css', value, pickId: payload.pickId });
    assert.equal(none.response.value.selection, undefined);
  }
  const unknown = await send(page, { type: 'DI_TEST', locatorType: 'css', value: '#save', pickId: 'unknown' });
  assert.equal(unknown.response.value.selection, undefined);
  await child.evaluate(() => document.querySelector('#inner').remove());
  const detached = await send(page, { type: 'DI_TEST', locatorType: 'css', value: '#save', pickId: payload.pickId });
  assert.equal(detached.response.value.selection, 'detached');
});

test('picker bridge: unique decoys, stale proposals and replacement nodes cannot verify a fix', async () => {
  const fix = async () => (await send(page, { type: 'DI_FIX', value: '#save' })).response.value.proposalId;
  const verify = async (proposalId, value) => (await send(page, {
    type: 'DI_TEST', locatorType: 'css', value, proposalId, aggregateFrames: true
  })).response.value;
  const first = await fix();
  assert.ok(first);
  assert.equal((await verify(first, '#save')).sameProposal, true);
  const decoy = await verify(first, '#email');
  assert.equal(decoy.count, 1);
  assert.equal(decoy.sameProposal, false);
  const second = await fix();
  assert.equal((await verify(first, '#save')).sameProposal, false);
  await page.evaluate(() => {
    const button = document.querySelector('#save');
    button.replaceWith(button.cloneNode(true));
  });
  const replaced = await verify(second, '#save');
  assert.equal(replaced.count, 1);
  assert.equal(replaced.sameProposal, false);
});

test('picker bridge: no-attribute preference also covers indexed XPath', async () => {
  const payload = await page.evaluate(() => {
    DI.preferences = { noAttributes: true };
    try { return DI.picker.describe(document.querySelector('#save')); }
    finally { delete DI.preferences; }
  });
  assert.ok(payload.css.best && payload.xpath.indexed);
  assert.ok(payload.css.candidates.every(c => !/[#.\[]/.test(c.selector)));
  assert.ok(payload.xpath.candidates.every(c => !c.xpath.includes('@')));
  assert.doesNotMatch(payload.xpath.indexed.xpath, /@/);
});

test('picker bridge: an older scroll cannot supersede a newer clear', async () => {
  const visualSession = 'test-panel';
  await send(page, { type: 'DI_CLEAR', visualSession, visualRevision: 2 });
  const stale = await send(page, { type: 'DI_TEST', locatorType: 'css', value: '#save',
    highlight: true, matchIndex: 0, visualSession, visualRevision: 1 });
  assert.equal(stale.response.value.error, 'Superseded highlight request');
  assert.equal(await page.locator('#save').evaluate(node => node.style.outline), '');
});

test('picker bridge: hidden menus do not retain a right-click target for later copy', async () => {
  await page.evaluate(() => {
    DI.preferences = { hideMenus: true };
    document.querySelector('#save').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    delete DI.preferences;
  });
  const copy = await send(page, { type: 'DI_COPY_BEST' });
  assert.equal(copy.response.value.error, 'No context element recorded');
});
