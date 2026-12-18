'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { launchChromium, sourcePolicy, socketAllowed, ToolInputError } = require('../../mcp/lib/browser-policy');

test('missing bundled browser tries only sandboxed system candidates', async () => {
  const attempts = [];
  const browser = {};
  const result = await launchChromium({ async launch(options) {
    attempts.push(options);
    if (attempts.length === 1) throw new Error("Executable doesn't exist at /missing");
    return browser;
  } }, '');
  assert.equal(result, browser);
  assert.equal(attempts.length, 2);
  assert.ok(attempts[1].executablePath);
  for (const options of attempts) {
    assert.equal(options.chromiumSandbox, true);
    assert.deepEqual(options.args, ['--disable-dev-shm-usage']);
    assert.equal(options.ignoreDefaultArgs, undefined);
  }
});

test('sandbox failure stops discovery and does not echo launcher suggestions', async () => {
  let calls = 0;
  await assert.rejects(launchChromium({ async launch(options) {
    calls++;
    assert.equal(options.chromiumSandbox, true);
    throw new Error('No usable sandbox! chromiumSandbox: false');
  } }, ''), error => {
    assert.match(error.message, /Sandboxed Chromium/);
    assert.doesNotMatch(error.message, /false/);
    return true;
  });
  assert.equal(calls, 1);
});

test('an operator-selected executable is required when configured', async () => {
  const attempts = [];
  await assert.rejects(launchChromium({ async launch(options) {
    attempts.push(options);
    throw new Error("Executable doesn't exist at /missing");
  } }, '/missing'), /DI_CHROME_PATH/);
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].executablePath, '/missing');
  assert.equal(attempts[0].chromiumSandbox, true);
});

test('default loopback development accepts HTTP(S) and scopes resources to one origin', () => {
  for (const host of ['localhost', '127.0.0.1', '[::1]']) {
    const origin = 'http://' + host + ':3456';
    const policy = sourcePolicy({ url: origin + '/app?q=1#part' }, {});
    assert.ok(policy.allows(origin + '/assets/main.js'));
    assert.equal(policy.allows('https://' + host + ':3456/'), false);
    assert.equal(policy.allows('http://' + host + ':3457/'), false);
    assert.equal(policy.allows('file:///example'), false);
  }
  for (const url of ['https://localhost.example.test', 'http://localhost@example.test',
    'http://user:pass@localhost', 'https://example.test', 'http://10.0.0.1',
    'file:///demo.html', 'javascript:void(0)', 'data:text/html,hello', 'about:blank', '//localhost']) {
    assert.throws(() => sourcePolicy({ url }, {}), ToolInputError);
  }
});

test('exact configured origins replace defaults and tool input cannot expand them', () => {
  const url = 'https://app.example.test/';
  const env = { DI_MCP_ALLOWED_ORIGINS: 'https://APP.example.test:443, http://127.0.0.1:9000' };
  const policy = sourcePolicy({ url }, env);
  assert.ok(policy.allows('http://127.0.0.1:9000/script'));
  assert.equal(policy.allows('http://127.0.0.1:9001'), false);
  assert.equal(policy.allows('https://app.example.test.evil.test/'), false);
  assert.throws(() => sourcePolicy({ url, ...env }, {}), ToolInputError);
  assert.throws(() => sourcePolicy({ url: 'http://localhost/' }, env), ToolInputError);
  assert.throws(() => sourcePolicy({ url: 'http://localhost/' }, { DI_MCP_ALLOWED_ORIGINS: '' }), ToolInputError);
  for (const invalid of ['*', 'file:///tmp', 'https://*.example.test', url + 'a', url + '?q', url + ',']) {
    assert.throws(() => sourcePolicy({ url }, { DI_MCP_ALLOWED_ORIGINS: invalid }), /Invalid DI_MCP_ALLOWED_ORIGINS/);
  }
  const offline = sourcePolicy({ html: '<button>Test</button>' }, env);
  assert.equal(offline.offline, true);
  assert.equal(offline.allows(url), false);
});

test('development WebSockets must match a permitted HTTP(S) origin', () => {
  const policy = sourcePolicy({ url: 'http://localhost:3000' }, {});
  assert.ok(socketAllowed(policy, 'ws://localhost:3000/hmr'));
  assert.equal(socketAllowed(policy, 'wss://localhost:3000/hmr'), false);
  assert.equal(socketAllowed(policy, 'ws://localhost:3001/hmr'), false);
  assert.equal(socketAllowed(policy, 'ws://localhost:3000@other.example.test/hmr'), false);
  assert.equal(socketAllowed(sourcePolicy({ html: '<p>Offline</p>' }, {}), 'ws://localhost:3000'), false);
  assert.throws(() => sourcePolicy({ url: 'ws://localhost:3000/hmr' }, {}), ToolInputError);
});
