'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Objects created inside vm contexts have foreign prototypes; compare their data.
const same = (actual, expected, message) => {
  const clean = JSON.parse(JSON.stringify(actual));
  if (Array.isArray(clean)) for (const call of clean) {
    if (call.message && call.message.type === 'DI_START') {
      assert.equal(typeof call.message.sessionId, 'string');
      delete call.message.sessionId;
    }
  }
  assert.deepEqual(clean, JSON.parse(JSON.stringify(expected)), message);
};

const ROOT = path.resolve(__dirname, '..', '..');
const SOURCE = fs.readFileSync(path.join(ROOT, 'src/background.js'), 'utf8');

const tick = () => new Promise((resolve) => setImmediate(resolve));

const loadBackground = () => {
  const calls = { menus: [], opened: [], sent: [], session: {}, local: {}, behavior: [], created: [], removeAll: 0, queries: [], activeTabs: [{ id: 5, windowId: 2 }] };
  const listeners = { installed: [], clicked: [], action: [], message: [], command: [], updated: [], removed: [], storage: [] };
  const chrome = {
    runtime: {
      lastError: undefined,
      onInstalled: { addListener: (fn) => listeners.installed.push(fn) },
      onMessage: { addListener: (fn) => listeners.message.push(fn) }
    },
    sidePanel: {
      setPanelBehavior: async (options) => { calls.behavior.push(options); },
      open: async (options) => { calls.opened.push(options); }
    },
    contextMenus: {
      create: (options, callback) => { calls.menus.push(options); if (callback) callback(); },
      removeAll: (callback) => { calls.removeAll += 1; if (callback) callback(); },
      onClicked: { addListener: (fn) => listeners.clicked.push(fn) }
    },
    action: { onClicked: { addListener: (fn) => listeners.action.push(fn) } },
    tabs: {
      onUpdated: { addListener: (fn) => listeners.updated.push(fn) },
      onRemoved: { addListener: (fn) => listeners.removed.push(fn) },
      get: async (id) => calls.activeTabs.find((tab) => tab.id === id),
      query: async (query) => { calls.queries.push(query); return calls.activeTabs; },
      sendMessage: async (tabId, message, options) => { calls.sent.push(Object.assign({ tabId, message }, options ? { options } : {})); },
      create: async (options) => { calls.created.push(options); }
    },
    commands: {
      onCommand: { addListener: (fn) => listeners.command.push(fn) }
    },
    storage: {
      onChanged: { addListener: (fn) => listeners.storage.push(fn) },
      local: {
        get: async (key) => ({ [key]: calls.local[key] }),
        remove: async (keys) => { for (const key of [keys].flat()) delete calls.local[key]; }
      },
      session: {
        set: async (values) => { Object.assign(calls.session, values); },
        get: async (key) => ({ [key]: calls.session[key] }),
        remove: async (keys) => { for (const key of [keys].flat()) delete calls.session[key]; }
      }
    }
  };
  calls.locks = [];
  const navigator = { locks: { request: async (key, callback) => {
    calls.locks.push(key);
    return callback();
  } } };
  vm.runInNewContext(SOURCE, { chrome, console, navigator });
  return { calls, listeners, chrome };
};

test('background: install registers menus and side-panel behavior', async () => {
  const { calls, listeners } = loadBackground();
  assert.equal(listeners.installed.length, 1);
  await listeners.installed[0]();
  await tick();
  same(calls.behavior, [{ openPanelOnActionClick: false }]);
  same(calls.menus.map((item) => item.id), ['di-pick', 'di-copy-best']);
  for (const menu of calls.menus) {
    same(menu.contexts, ['all']);
    assert.match(menu.title, /DOM Inspector/);
  }
});

test('background: context-menu pick opens the panel and starts the picker', async () => {
  const { calls, listeners } = loadBackground();
  const tab = { id: 7, windowId: 3 };
  listeners.clicked[0]({ menuItemId: 'di-pick' }, tab);
  await tick();
  same(calls.opened, [{ windowId: 3 }]);
  same(calls.sent, [{ tabId: 7, message: { type: 'DI_START' } }]);
});

test('background: context-menu copy asks the page for its best selector', async () => {
  const { calls, listeners } = loadBackground();
  listeners.clicked[0]({ menuItemId: 'di-copy-best' }, { id: 9, windowId: 4 });
  await tick();
  same(calls.opened, []);
  same(calls.sent, [{ tabId: 9, message: { type: 'DI_COPY_BEST' } }]);
});

test('background: context-menu events without a tab are ignored', async () => {
  const { calls, listeners } = loadBackground();
  listeners.clicked[0]({ menuItemId: 'di-pick' }, null);
  listeners.clicked[0]({ menuItemId: 'di-copy-best' }, {});
  await tick();
  same(calls.opened, []);
  same(calls.sent, []);
});

test('background: toolbar action opens the side panel', async () => {
  const { calls, listeners } = loadBackground();
  await listeners.action[0]({ windowId: 11 });
  same(calls.opened, [{ windowId: 11 }]);
});

test('background: selections are scoped to tab and current URL', async () => {
  const { calls, listeners } = loadBackground();
  calls.activeTabs = [{ id: 5, url: 'https://example.test/' }, { id: 6, url: 'https://other.test/' }];
  const payload = { url: 'https://example.test/', element: { id: 'save' } };
  listeners.message[0]({ type: 'DI_ELEMENT', payload }, { tab: calls.activeTabs[0] }, () => {});
  await tick();
  const get = async (tabId) => {
    let response;
    listeners.message[0]({ type: 'DI_GET_LAST', tabId }, {}, (value) => { response = value; });
    await tick();
    return response.payload;
  };
  same(await get(5), payload);
  assert.equal(await get(6), null);
  calls.activeTabs[0].url = 'https://example.test/route';
  assert.equal(await get(5), null);
  listeners.updated[0](5, { status: 'loading' });
  await tick();
  assert.equal(calls.session['di:lastPick:5'], undefined);
});

test('background: unrelated messages are ignored', () => {
  const { listeners } = loadBackground();
  assert.equal(listeners.message[0]({ type: 'DI_NOPE' }, {}, () => {}), undefined);
  assert.equal(listeners.message[0](null, {}, () => {}), undefined);
});

test('background: install/update recreates menus without stale ids', async () => {
  const { calls, listeners } = loadBackground();
  await listeners.installed[0]();
  await listeners.installed[0]();
  await tick();
  assert.equal(calls.removeAll, 2);
  assert.equal(calls.menus.length, 4);
  same(calls.menus.map((item) => item.id), ['di-pick', 'di-copy-best', 'di-pick', 'di-copy-best']);
});

test('background: saved preference hides menus on upgrade and local changes restore them', async () => {
  const { calls, listeners } = loadBackground();
  calls.local['di:preferences'] = { hideMenus: true };
  await listeners.installed[0]({ reason: 'update' });
  assert.equal(calls.removeAll, 1);
  assert.equal(calls.menus.length, 0);
  calls.local['di:preferences'] = { hideMenus: false };
  listeners.storage[0]({ 'di:preferences': { newValue: calls.local['di:preferences'] } }, 'local');
  await tick();
  same(calls.menus.map((item) => item.id), ['di-pick', 'di-copy-best']);
  listeners.storage[0]({ 'di:preferences': {} }, 'sync');
  await tick();
  assert.equal(calls.removeAll, 2);
});

test('background: preference changes during a menu rebuild are applied in order', async () => {
  const { calls, listeners, chrome } = loadBackground();
  let finishRemoval;
  const active = new Set();
  chrome.contextMenus.create = (options, callback) => { active.add(options.id); callback(); };
  chrome.contextMenus.removeAll = (callback) => {
    calls.removeAll += 1;
    finishRemoval = () => { active.clear(); callback(); };
  };
  const installing = listeners.installed[0]();
  await tick();
  calls.local['di:preferences'] = { hideMenus: true };
  listeners.storage[0]({ 'di:preferences': { newValue: calls.local['di:preferences'] } }, 'local');
  finishRemoval();
  await installing;
  await tick();
  assert.equal(calls.removeAll, 2);
  finishRemoval();
  await tick();
  assert.equal(active.size, 0);
});

test('background: start-pick command opens the panel and starts picking', async () => {
  const { calls, listeners } = loadBackground();
  assert.equal(listeners.command.length, 1);
  await listeners.command[0]('start-pick');
  await tick();
  same(calls.queries, [{ active: true, currentWindow: true }]);
  same(calls.opened, [{ windowId: 2 }]);
  same(calls.sent, [{ tabId: 5, message: { type: 'DI_START' } }]);

  await listeners.command[0]('something-else');
  await tick();
  assert.equal(calls.sent.length, 1);
  assert.equal(calls.opened.length, 1);
});

test('background: start-pick command ignores a missing active tab', async () => {
  const { calls, listeners } = loadBackground();
  calls.activeTabs = [];
  await listeners.command[0]('start-pick');
  await tick();
  same(calls.opened, []);
  same(calls.sent, []);
});

test('background: copy-best targets the right-clicked frame', async () => {
  const { calls, listeners } = loadBackground();
  listeners.clicked[0]({ menuItemId: 'di-copy-best', frameId: 4 }, { id: 9, windowId: 4 });
  await tick();
  same(calls.sent, [{
    tabId: 9,
    message: { type: 'DI_COPY_BEST' },
    options: { frameId: 4 }
  }]);
});

test('background: start-pick swallows restricted-tab failures', async () => {
  const { listeners, chrome } = loadBackground();
  chrome.tabs.query = async () => { throw new Error('restricted page'); };
  await assert.doesNotReject(listeners.command[0]('start-pick'));
});

test('background: start-pick still sends when the side panel rejects', async () => {
  const { calls, listeners, chrome } = loadBackground();
  chrome.sidePanel.open = async () => { throw new Error('panel unavailable'); };
  await assert.doesNotReject(listeners.command[0]('start-pick'));
  await tick();
  same(calls.sent, [{ tabId: 5, message: { type: 'DI_START' } }]);
});

test('background: context-menu pick starts only the clicked frame', async () => {
  const { calls, listeners } = loadBackground();
  listeners.clicked[0]({ menuItemId: 'di-pick', frameId: 6 }, { id: 11, windowId: 3 });
  await tick();
  same(calls.opened, [{ windowId: 3 }]);
  same(calls.sent, [{ tabId: 11, message: { type: 'DI_START' }, options: { frameId: 6 } }]);
});

test('background: stop requests are relayed only to the sender tab', async () => {
  const { calls, listeners } = loadBackground();
  listeners.message[0]({ type: 'DI_PICK_STOP_REQUEST', sessionId: 'old' }, { tab: { id: 7 } }, () => {});
  await tick();
  same(calls.sent, [{ tabId: 7, message: { type: 'DI_STOP_SESSION', sessionId: 'old' } }]);
});

test('background: upgrades discard old automatic records and keep explicit saves and preferences', async () => {
  const { calls, listeners } = loadBackground();
  const retained = { 'di:panel:saved': [{ value: '#save' }], 'di:preferences': { quote: 'double' } };
  Object.assign(calls.local, retained, {
    'di:panel:history': [{ url: 'https://example.test/?token=private' }],
    'di:panel:focus': { target: 'tester', value: '#private' }
  });
  listeners.installed[0]({ reason: 'update' });
  await tick();
  same(calls.local, retained);
  same(calls.session, {});
});

test('background: navigation and close discard only that tab’s selection and popup request', async () => {
  const { calls, listeners } = loadBackground();
  for (const id of [5, 6, 7]) {
    calls.session[`di:lastPick:${id}`] = { payload: {} };
    calls.session[`di:panel:focus:${id}`] = { target: 'tester', at: 100 };
  }
  listeners.updated[0](5, { url: 'https://example.test/new' });
  listeners.removed[0](6);
  await tick();
  same(calls.locks, ['di:panel:focus:5', 'di:panel:focus:6']);
  same(Object.keys(calls.session).sort(), ['di:lastPick:7', 'di:panel:focus:7']);
});
