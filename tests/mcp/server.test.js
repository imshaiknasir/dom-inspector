'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');

const ROOT = path.resolve(__dirname, '..', '..');
const SERVER = path.join(ROOT, 'mcp', 'server.js');
const FIXTURE = fs.readFileSync(path.join(ROOT, 'tests', 'fixture.html'), 'utf8');

let client;
let server;
let crossServer;
let blockedServer;
let blockedURL;
let blockedHits = 0;
let baseURL;
let stderr = '';

const call = async (name, args) => {
  const result = await client.callTool({ name, arguments: args });
  assert.ok(result.content && result.content[0] && result.content[0].type === 'text', `${name} returned text content`);
  let data;
  try { data = JSON.parse(result.content[0].text); } catch (_) { data = { raw: result.content[0].text }; }
  return { result, data };
};

const toolNames = ['generate_locators', 'verify_locator', 'heal_locator', 'list_elements'];

before(async () => {
  blockedServer = http.createServer((request, response) => {
    blockedHits += 1;
    if (request.url === '/landing') {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end('<button id="outside-fixture">Outside fixture</button>');
      return;
    }
    response.writeHead(204);
    response.end();
  });
  await new Promise((resolve) => blockedServer.listen(0, '127.0.0.1', resolve));
  blockedURL = `http://127.0.0.1:${blockedServer.address().port}/`;
  crossServer = http.createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end('<!doctype html><button id="cross-only">Cross only</button>');
  });
  await new Promise((resolve) => crossServer.listen(0, '127.0.0.1', resolve));
  const crossURL = `http://127.0.0.1:${crossServer.address().port}/`;
  server = http.createServer((request, response) => {
    if (request.url === '/favicon.ico') {
      response.writeHead(204);
      response.end();
      return;
    }
    if (request.url === '/redirect') {
      response.writeHead(302, { location: blockedURL + 'landing' });
      response.end();
      return;
    }
    if (request.url === '/blocked-image') {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end(`<!doctype html><img src="${blockedURL}image"><button id="local">Local</button>`);
      return;
    }
    if (request.url === '/verify-frames') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(`<!doctype html><button class="shared">Main</button><iframe srcdoc="&lt;button class='shared'&gt;Child&lt;/button&gt;&lt;button id='child-only'&gt;Child only&lt;/button&gt;"></iframe>`);
      return;
    }
    if (request.url === '/cross-frame') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(`<!doctype html><iframe id="cross" src="${crossURL}"></iframe>`);
      return;
    }
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(FIXTURE);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseURL = `http://127.0.0.1:${server.address().port}/`;

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [SERVER],
    cwd: ROOT,
    env: {
      DI_MCP_ALLOWED_ORIGINS: [new URL(baseURL).origin, new URL(crossURL).origin].join(',')
    },
    stderr: 'pipe'
  });
  if (transport.stderr) transport.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
  client = new Client({ name: 'dom-inspector-mcp-tests', version: '1.0.0' });
  await client.connect(transport);
});

after(async () => {
  if (client) await client.close().catch(() => {});
  if (server) await new Promise((resolve) => server.close(resolve));
  if (crossServer) await new Promise((resolve) => crossServer.close(resolve));
  if (blockedServer) await new Promise((resolve) => blockedServer.close(resolve));
  if (process.env.DI_MCP_DEBUG) process.stderr.write(stderr);
});

test('MCP: server advertises every tool with a JSON input schema', { timeout: 60000 }, async () => {
  const listed = await client.listTools();
  const names = listed.tools.map((tool) => tool.name);
  assert.deepEqual(names.sort(), [...toolNames].sort());
  for (const tool of listed.tools) {
    assert.equal(tool.inputSchema.type, 'object', tool.name);
    assert.ok(tool.description && tool.description.length > 40, tool.name);
  }
  const generate = listed.tools.find((tool) => tool.name === 'generate_locators');
  assert.ok(generate.inputSchema.properties.target);
  assert.ok(generate.inputSchema.properties.url);
  assert.ok(generate.inputSchema.properties.html);
  const heal = listed.tools.find((tool) => tool.name === 'heal_locator');
  assert.ok(heal.inputSchema.properties.prefer);
});

test('URL sources reject disallowed schemes, credentials and origins without revealing input', { timeout: 60000 }, async () => {
  const inputs = [
    'file:///private/example.html',
    'data:text/html,<button>example</button>',
    'http://test-user:test-password@127.0.0.1/',
    'https://shop.example.test/private?token=example',
    blockedURL + 'unlisted'
  ];
  const argsByTool = {
    generate_locators: { target: { css: '#save' } },
    verify_locator: { locator: '#save' },
    heal_locator: { locator: '#save' },
    list_elements: {}
  };
  let genericError;
  for (const [name, args] of Object.entries(argsByTool)) {
    for (const url of inputs) {
      const { result, data } = await call(name, { ...args, url });
      assert.equal(result.isError, true);
      assert.equal(data.errorType, 'invalid-input');
      assert.equal(typeof data.error, 'string');
      assert.ok(data.error.length > 0);
      if (genericError === undefined) genericError = data.error;
      assert.equal(data.error, genericError);
      assert.doesNotMatch(JSON.stringify(result), /(?:file:|data:|https?:\/\/|test-user|test-password|shop\.example\.test|token=)/i);
    }
  }
  assert.equal(blockedHits, 0);
});

test('an allowed page cannot fetch an image from an unlisted port through routing', { timeout: 60000 }, async () => {
  const beforeHits = blockedHits;
  const { data } = await call('list_elements', { url: baseURL + 'blocked-image', waitUntil: 'load' });
  assert.ok(data.elements.some(element => element.id === 'local'));
  assert.equal(blockedHits, beforeHits);
});

test('raw HTML blocks subresource network requests', { timeout: 60000 }, async () => {
  const beforeHits = blockedHits;
  const { result, data } = await call('list_elements', {
    html: `<!doctype html><img src="${blockedURL}image"><button id="offline">Offline</button>`,
    waitUntil: 'load'
  });
  assert.equal(result.isError, undefined);
  assert.equal(data.ok, true);
  assert.ok(data.elements.some(element => element.id === 'offline'));
  assert.equal(blockedHits, beforeHits);
});

test('a redirect to an unlisted origin never returns a locator analysis', async () => {
  const { result, data } = await call('list_elements', { url: baseURL + 'redirect' });
  // The destination may receive the HTTP request before the final URL check.
  assert.equal(result.isError, true);
  assert.equal(data.ok, false);
  assert.equal(data.elements, undefined);
  assert.doesNotMatch(JSON.stringify(result), /outside-fixture/);
});

test('generate_locators: CSS target on a URL returns all five formats', { timeout: 60000 }, async () => {
  const { result, data } = await call('generate_locators', {
    url: baseURL,
    target: { css: '#save' }
  });
  assert.equal(result.isError, undefined);
  assert.equal(data.ok, true);
  assert.equal(data.source.kind, 'url');
  assert.equal(data.element.id, 'save');
  assert.equal(data.element.role, 'button');
  assert.equal(data.css.best.value, '#save');
  assert.equal(data.css.best.unique, true);
  assert.ok(data.css.candidates.length > 1);
  assert.ok(data.xpath.best.value);
  assert.equal(data.xpath.best.unique, true);
  assert.match(data.playwright.best.value, /getByTestId\('save-btn'\)|getByRole\('button'/);
  assert.equal(data.playwright.best.unique, true);
  assert.equal(data.selenium.strategies.cssSelector.value, '#save');
  assert.match(data.selenium.snippets.css, /driver\.findElement\(By\.cssSelector\('#save'\)\)/);
  assert.equal(data.cypress.css, "cy.get('#save')");
  assert.ok(data.cypress.snippets.some((row) => row.type === 'cypress-xpath'));
  assert.equal(data.recommended.value, data.playwright.best.value);
  assert.equal(data.locators.css, '#save');
  assert.equal(data.locators.xpath, "//*[@id='save']");
  assert.match(data.locators.playwright, /getByTestId\('save-btn'\)|getByRole\('button'/);
  assert.match(data.locators.selenium, /By\.cssSelector\('#save'\)/);
  assert.equal(data.locators.cypress, "cy.get('#save')");
});

test('generate_locators: XPath target on raw HTML', { timeout: 60000 }, async () => {
  const html = '<!doctype html><button id="go" data-testid="go">Go</button>';
  const { data } = await call('generate_locators', {
    html,
    target: { xpath: "//button[@data-testid='go']" }
  });
  assert.equal(data.ok, true);
  assert.equal(data.target.method, 'xpath');
  assert.equal(data.element.id, 'go');
  assert.equal(data.css.best.value, '#go');
  assert.equal(data.xpath.best.value, "//*[@id='go']");
  assert.match(data.selenium.snippets.xpath, /By\.xpath/);
});

test('generate_locators: text target resolves the smallest matching element', { timeout: 60000 }, async () => {
  const html = '<!doctype html><div><button id="nested">Nested label</button></div>';
  const { data } = await call('generate_locators', {
    html,
    target: { text: 'Nested label', exact: true }
  });
  assert.equal(data.element.id, 'nested');
  assert.equal(data.target.method, 'text');
  assert.match(data.playwright.best.value, /getByRole\('button'|getByText\('Nested label'/);
});

test('generate_locators: Playwright target expressions are accepted', { timeout: 60000 }, async () => {
  const { data } = await call('generate_locators', {
    html: '<!doctype html><button id="pw">Playwright target</button>',
    target: { playwright: "page.getByRole('button', { name: 'Playwright target' })" }
  });
  assert.equal(data.target.method, 'playwright');
  assert.equal(data.element.id, 'pw');
  assert.equal(data.css.best.value, '#pw');
});

test('generate_locators: target.index selects among repeated matches', { timeout: 60000 }, async () => {
  const html = '<!doctype html><button class="item">First</button><button class="item">Second</button>';
  const { data } = await call('generate_locators', {
    html,
    target: { css: '.item', index: 1 }
  });
  assert.equal(data.target.matchCount, 2);
  assert.equal(data.target.selectedIndex, 1);
  assert.equal(data.element.text, 'Second');
  assert.equal(data.css.best.unique, true);
});

test('generate_locators: viewport coordinates pierce open shadow roots', { timeout: 60000 }, async () => {
  const html = `<!doctype html>
    <button id="hit" style="position:absolute;left:20px;top:20px;width:140px;height:40px">Hit</button>
    <div id="host" style="position:absolute;left:20px;top:90px;width:140px;height:40px"></div>
    <script>
      document.getElementById('host').attachShadow({ mode: 'open' }).innerHTML =
        '<button id="shadow-hit" style="width:140px;height:40px">Shadow hit</button>';
    </script>`;
  const plain = await call('generate_locators', {
    html,
    target: { coordinates: { x: 60, y: 35 } }
  });
  assert.equal(plain.data.element.id, 'hit');
  assert.equal(plain.data.target.method, 'coordinates');
  const shadow = await call('generate_locators', {
    html,
    target: { coordinates: { x: 60, y: 105 } }
  });
  assert.equal(shadow.data.element.id, 'shadow-hit');
  assert.ok(shadow.data.playwright.candidates.some((row) => /locator\('#host'\)/.test(row.value)));
});

test('generate_locators: targets inside same-origin frames get frame locators', { timeout: 60000 }, async () => {
  const { data } = await call('generate_locators', {
    url: baseURL,
    target: { css: '#inner' }
  });
  assert.equal(data.element.id, 'inner');
  assert.deepEqual(data.frameLocators, ["frameLocator('#frame')"]);
  assert.match(data.playwright.best.value, /frameLocator\('#frame'\)/);
  assert.match(data.selenium.frame, /switchTo\(\)\.frame/);
});

test('cross-origin frames are excluded instead of returning an unscoped locator', { timeout: 60000 }, async () => {
  const listing = await call('list_elements', { url: baseURL + 'cross-frame' });
  assert.equal(listing.data.totalMatched, 0);
  assert.equal(listing.data.framesScanned, 1);
  const generated = await call('generate_locators', {
    url: baseURL + 'cross-frame',
    target: { css: '#cross-only' }
  });
  assert.equal(generated.result.isError, true);
  assert.match(generated.data.error, /No element matched/);
});

test('verify_locator: unique, non-unique, and missing results', { timeout: 60000 }, async () => {
  const unique = await call('verify_locator', { url: baseURL, locator: '#save' });
  assert.equal(unique.data.ok, true);
  assert.equal(unique.data.matchCount, 1);
  assert.equal(unique.data.unique, true);
  assert.equal(unique.data.type, 'css');
  assert.equal(unique.data.matches[0].id, 'save');
  assert.match(unique.data.advice, /Unique/);

  const many = await call('verify_locator', { url: baseURL, locator: '#people .rowbtn' });
  assert.equal(many.data.ok, true);
  assert.equal(many.data.matchCount, 2);
  assert.equal(many.data.unique, false);
  assert.equal(many.data.matches.length, 2);
  assert.match(many.data.advice, /heal_locator/);

  const xpath = await call('verify_locator', {
    url: baseURL,
    locator: "//button[@id='save']"
  });
  assert.equal(xpath.data.type, 'xpath');
  assert.equal(xpath.data.matchCount, 1);
  assert.equal(xpath.data.unique, true);

  const playwright = await call('verify_locator', {
    url: baseURL,
    locator: "page.getByRole('button', { name: 'Save changes', exact: true })"
  });
  assert.equal(playwright.data.type, 'playwright');
  assert.equal(playwright.data.matchCount, 1);
  assert.equal(playwright.data.unique, true);

  const missing = await call('verify_locator', { url: baseURL, locator: '#does-not-exist' });
  assert.equal(missing.data.ok, false);
  assert.equal(missing.data.matchCount, 0);
  assert.match(missing.data.advice, /No match/);
});

test('verify_locator: counts accessible frames and respects Playwright page scope', { timeout: 60000 }, async () => {
  for (const [locator, type] of [['.shared', 'css'], ["//button[@class='shared']", 'xpath']]) {
    const { data } = await call('verify_locator', { url: baseURL + 'verify-frames', locator, type, maxMatches: 1 });
    assert.equal(data.matchCount, 2);
    assert.equal(data.unique, false);
    assert.equal(data.matches.length, 1);
    assert.equal(data.scope, 'accessible-frames');
  }
  const healed = await call('heal_locator', { url: baseURL + 'verify-frames', locator: '.shared' });
  assert.equal(healed.data.ok, false);
  assert.equal(healed.data.status, 'not-unique');
  assert.equal(healed.data.verified.matchCount, 2);
  assert.equal(healed.data.verified.unique, false);
  assert.doesNotMatch(healed.data.advice, /already unique/);
  const child = await call('verify_locator', { url: baseURL + 'verify-frames', locator: '#child-only' });
  assert.equal(child.data.matchCount, 1);
  assert.equal(child.data.unique, true);
  assert.ok(child.data.matches[0].frame);
  const pw = await call('verify_locator', { url: baseURL + 'verify-frames', locator: "page.locator('.shared')" });
  assert.equal(pw.data.matchCount, 1);
  assert.equal(pw.data.scope, 'main-frame');
  const pwChild = await call('verify_locator', { url: baseURL + 'verify-frames', locator: "page.locator('#child-only')" });
  assert.equal(pwChild.data.matchCount, 0);
  const explicit = await call('verify_locator', {
    url: baseURL + 'verify-frames', locator: "page.frameLocator('iframe').locator('#child-only')"
  });
  assert.equal(explicit.data.matchCount, 1);
  assert.equal(explicit.data.matches[0].id, 'child-only');
  const siblings = await call('verify_locator', {
    html: '<iframe srcdoc="<button>One</button>"></iframe><iframe srcdoc="<button>Two</button>"></iframe>',
    locator: '//button', waitUntil: 'load'
  });
  assert.equal(siblings.data.matchCount, 2);
  assert.equal(siblings.data.unique, false);
  assert.deepEqual(siblings.data.matches.map(match => match.text), ['One', 'Two']);
});

test('verify_locator: parser errors are reported and not thrown', { timeout: 60000 }, async () => {
  const { result, data } = await call('verify_locator', { url: baseURL, locator: 'div[', type: 'css' });
  assert.equal(result.isError, undefined);
  assert.equal(data.ok, false);
  assert.equal(data.matchCount, 0);
  assert.ok(data.error);
});

test('heal_locator: a unique input is reported valid without a rewrite', { timeout: 60000 }, async () => {
  const { data } = await call('heal_locator', { url: baseURL, locator: '#save' });
  assert.equal(data.ok, true);
  assert.equal(data.status, 'valid');
  assert.equal(data.fixed, '#save');
  assert.equal(data.verified.unique, true);
  assert.equal(data.previous.matchCount, 1);
});

test('heal_locator: prefer chooses the output format for broken input', { timeout: 60000 }, async () => {
  const { data } = await call('heal_locator', {
    url: baseURL,
    locator: '#sav',
    prefer: 'playwright'
  });
  assert.equal(data.ok, true);
  assert.equal(data.status, 'healed');
  assert.match(data.fixed, /^page\./);
  assert.match(data.fixed, /getByTestId|getByRole|getByText|locator/);
  assert.equal(data.verified.unique, true);
});

test('heal_locator: repairs a broken selector and re-verifies it', { timeout: 60000 }, async () => {
  const { data } = await call('heal_locator', {
    url: baseURL,
    locator: '#sav',
    prefer: 'css'
  });
  assert.equal(data.ok, true);
  assert.equal(data.status, 'healed');
  assert.equal(data.fixed, '#save');
  assert.equal(data.verified.unique, true);
  assert.equal(data.verified.matchCount, 1);
  assert.equal(data.element.id, 'save');
  assert.equal(data.css.best.value, '#save');
});

test('heal_locator: index chooses one of several matches and returns a unique locator', { timeout: 60000 }, async () => {
  const { data } = await call('heal_locator', {
    url: baseURL,
    locator: '#people .rowbtn',
    index: 1,
    prefer: 'playwright'
  });
  assert.equal(data.ok, true);
  assert.equal(data.status, 'healed');
  assert.equal(data.previous.matchCount, 2);
  assert.equal(data.selectedIndex, 1);
  assert.equal(data.verified.unique, true);
  assert.equal(data.verified.matchCount, 1);
  assert.match(data.fixed, /nth|getByRole|locator/);
  const check = await call('verify_locator', { url: baseURL, locator: data.fixed, type: data.verified.type });
  assert.equal(check.data.matchCount, 1);
  assert.equal(check.data.unique, true);
});

test('heal_locator: reports a missing target without claiming success', { timeout: 60000 }, async () => {
  const { result, data } = await call('heal_locator', {
    html: '<!doctype html><button id="only">Only</button>',
    locator: '.not-here-at-all',
    prefer: 'css'
  });
  assert.equal(result.isError, undefined);
  assert.equal(data.ok, false);
  assert.equal(data.status, 'not-found');
  assert.ok(data.error);
});

test('list_elements: returns visible interactive elements with best locators', { timeout: 60000 }, async () => {
  const { data } = await call('list_elements', { url: baseURL, limit: 50 });
  assert.equal(data.ok, true);
  assert.ok(data.totalMatched >= 6);
  assert.equal(data.returned, data.elements.length);
  const ids = data.elements.map((element) => element.id);
  assert.ok(ids.includes('save'));
  assert.ok(ids.includes('email'));
  assert.ok(ids.includes('shadowbtn'));
  assert.ok(ids.includes('inner'));
  const save = data.elements.find((element) => element.id === 'save');
  assert.equal(save.accessibleName, 'Save changes');
  assert.equal(save.locators.css.value, '#save');
  assert.equal(save.locators.css.unique, true);
  const inner = data.elements.find((element) => element.id === 'inner');
  assert.ok(inner.frame);
  assert.deepEqual(inner.frameLocators, ["frameLocator('#frame')"]);
  assert.ok(save.locators.playwright.value);
  const hidden = await call('list_elements', {
    html: '<!doctype html><button id="shown">Shown</button><button id="hidden" style="display:none">Hidden</button>',
    limit: 10
  });
  assert.deepEqual(hidden.data.elements.map((element) => element.id), ['shown']);
});

test('list_elements: an invalid selector is an input error', { timeout: 60000 }, async () => {
  const { result, data } = await call('list_elements', {
    html: '<!doctype html><div>Hello</div>',
    selector: 'div['
  });
  assert.equal(result.isError, true);
  assert.equal(data.errorType, 'invalid-input');
  assert.ok(data.error);
});

test('list_elements: page objects scope forms and verify each locator', { timeout: 60000 }, async () => {
  const html = '<form id="login"><input id="email" name="email" value="secret-editable-value">' +
    '<button id="submit">Submit</button><input id="hidden" style="display:none"></form>' +
    '<input id="external" form="login"><form id="other"><button>Other</button></form>' +
    '<iframe srcdoc="<button>Frame</button>"></iframe>';
  const { data } = await call('list_elements', { html, pageObject: { formSelector: '#login' } });
  assert.equal(data.pageObject.scope, 'form');
  assert.equal(data.pageObject.total, 2);
  assert.equal(data.pageObject.entries.length, 2);
  assert.ok(!JSON.stringify(data.pageObject).includes('secret-editable-value'));
  for (const [index, entry] of data.pageObject.entries.entries()) {
    assert.ok(entry.locator);
    const checked = await call('verify_locator', { html, locator: entry.locator, type: 'playwright' });
    assert.equal(checked.data.unique, true);
    assert.equal(checked.data.matches[0].id, ['email', 'submit'][index]);
  }
  const hidden = await call('list_elements', { html, pageObject: { formSelector: '#login' }, includeHidden: true });
  assert.equal(hidden.data.pageObject.total, 3);
  assert.deepEqual(hidden.data.pageObject.entries.map(entry => entry.name), ['email', 'submit', 'hidden']);
  const page = await call('list_elements', { html, pageObject: {}, limit: 1 });
  assert.equal(page.data.pageObject.total, 4);
  assert.equal(page.data.pageObject.entries.length, 1);
  const invalid = await call('list_elements', { html, pageObject: { formSelector: 'form' } });
  assert.equal(invalid.result.isError, true);
  assert.equal(invalid.data.errorType, 'invalid-input');
  const malformed = await call('list_elements', { html, pageObject: { formSelector: 'form[' } });
  assert.equal(malformed.data.errorType, 'invalid-input');
  const conflict = await call('list_elements', { html, selector: 'button', pageObject: {} });
  assert.equal(conflict.data.errorType, 'invalid-input');
});

test('input validation: url/html exclusivity and target selection fail closed', { timeout: 60000 }, async () => {
  const both = await call('generate_locators', {
    url: baseURL,
    html: '<button id="x">X</button>',
    target: { css: '#x' }
  });
  assert.equal(both.result.isError, true);
  assert.equal(both.data.errorType, 'invalid-input');
  assert.match(both.data.error, /exactly one of url or html/);

  const noTarget = await call('generate_locators', { html: '<button id="x">X</button>' });
  assert.equal(noTarget.result.isError, true);
  assert.match(noTarget.data.raw, /target/);
});
