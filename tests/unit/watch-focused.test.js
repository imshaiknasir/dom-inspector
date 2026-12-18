const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

test('watch reports observed changes and ignores a sample after stopping', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../../src/panel/panel.js'), 'utf8');
  const body = source.slice(source.indexOf('  let watch = null;'), source.indexOf('  let scrollIndex = 0;'));
  const nodes = {
    'di-input': { value: '.target' }, 'di-type': { value: 'css' },
    'di-all-frames': { checked: false },
    'di-watch': { setAttribute() {} }, 'di-watch-result': {}
  };
  const timers = new Map();
  let nextId = 0;
  let resolveSample;
  const requests = [];
  const context = {
    $: id => nodes[id], noMatches: result => result.count === 0,
    friendlyError: error => String(error),
    sendToTab: request => { requests.push(request); return new Promise(resolve => { resolveSample = resolve; }); },
    setTimeout: (fn, delay) => { const id = ++nextId; timers.set(id, { fn, delay }); return id; },
    clearTimeout: id => timers.delete(id)
  };
  vm.runInNewContext(body + '\nthis.toggle = toggleWatch;', context);
  const flush = () => new Promise(resolve => setImmediate(resolve));
  context.toggle();
  resolveSample({ ok: true, count: 1, visible: 1 });
  await flush();
  assert.match(nodes['di-watch-result'].textContent, /1 sample; 0 count changes/);
  const timer = [...timers.entries()].find(([, item]) => item.delay === 500);
  timers.delete(timer[0]);
  timer[1].fn();
  resolveSample({ ok: true, count: 2, visible: 2 });
  await flush();
  assert.match(nodes['di-watch-result'].textContent, /2 samples; 1 count change/);
  const next = [...timers.entries()].find(([, item]) => item.delay === 500);
  timers.delete(next[0]);
  next[1].fn();
  context.toggle();
  const stopped = nodes['di-watch-result'].textContent;
  resolveSample({ ok: true, count: 3, visible: 3 });
  await flush();
  assert.equal(nodes['di-watch-result'].textContent, stopped);
  assert.equal(timers.size, 0);
  assert.ok(requests.every(request => request.highlight === false));
});
