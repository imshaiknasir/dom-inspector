/* Test builder: generated snippets are data, never evaluated in the panel. */
(() => {
  "use strict";
  const DI = globalThis.DIPanel = globalThis.DIPanel || {};
  const quote = value => JSON.stringify(String(value ?? ""));
  const needsValue = new Set(["fill", "press", "select", "text", "value", "count"]);
  const actions = new Set(["click", "fill", "press", "hover", "check", "uncheck", "select", "visible", "hidden", "text", "value", "checked", "enabled", "count"]);
  // Restrict regexes to a linear-time subset of JavaScript's backtracking engine.
  // One quantified atom is allowed; quantified groups, assertions and backreferences are not.
  const safeRegex = (source, flags = "") => {
    if (source.length > 256) return false;
    let inClass = false, repeats = 0, previous = "";
    for (let i = 0; i < source.length; i++) {
      const ch = source[i];
      if (ch === "\\") {
        const next = source[++i];
        if (!next || /[1-9k]/.test(next)) return false;
        previous = "atom"; continue;
      }
      if (inClass) { if (ch === "]") { inClass = false; previous = "atom"; } continue; }
      if (ch === "[") { inClass = true; continue; }
      if (ch === "(" && source[i + 1] === "?") {
        if (source[i + 2] !== ":") return false;
        i += 2; previous = "open"; continue;
      }
      if (ch === "*" || ch === "+" || ch === "?" || ch === "{") {
        if (ch === "{") {
          const match = source.slice(i).match(/^\{(\d+)(?:,(\d*))?\}/);
          if (!match) return false;
          if (Number(match[1]) > 100 || (match[2] && Number(match[2]) > 100)) return false;
          i += match[0].length - 1;
        }
        if (previous !== "atom" || ++repeats > 1) return false;
        previous = "repeat"; continue;
      }
      if (ch === ")") previous = "group";
      else if (ch === "(" || ch === "|" || ch === "^" || ch === "$") previous = "other";
      else previous = "atom";
    }
    return !inClass && (!repeats || (source.startsWith("^") && !source.includes("|") && !flags.includes("m")));
  };

  // Parse only a single literal By call; never execute pasted code.
  function seleniumLocator(input) {
    let source = String(input).trim().replace(/;\s*$/, "").trim();
    // Python's find_element takes a strategy and literal value, rather than a
    // nested By call. Normalize only this exact form, never evaluate it.
    let pythonSource = source;
    const pythonWrapper = source.match(/^(?:driver\.find_element\(|\()\s*([\s\S]*)\s*\)$/);
    if (pythonWrapper) pythonSource = pythonWrapper[1].trim();
    const python = pythonSource.match(/^By\.(CSS_SELECTOR|XPATH|ID|NAME|CLASS_NAME|TAG_NAME|LINK_TEXT|PARTIAL_LINK_TEXT)\s*,\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')$/);
    if (python) {
      const names = { CSS_SELECTOR: 'css', XPATH: 'xpath', ID: 'id', NAME: 'name', CLASS_NAME: 'className', TAG_NAME: 'tagName', LINK_TEXT: 'linkText', PARTIAL_LINK_TEXT: 'partialLinkText' };
      source = `By.${names[python[1]]}(${python[2]})`;
    }
    const wrapper = source.match(/^driver\.findElement\(\s*(By\.[\s\S]*)\s*\)$/);
    if (wrapper) source = wrapper[1].trim();
    const match = source.match(/^By\.(css|cssSelector|xpath|id|name|className|tagName|linkText|partialLinkText)\(\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')\s*\)$/);
    if (!match) throw new Error("Enter a Selenium By locator with a quoted literal, such as By.css('#save').");
    const raw = match[2];
    let value;
    try {
      // Unknown escapes in a single-quoted JavaScript string can silently alter
      // the selector. Reject them rather than emitting a different locator.
      if (raw[0] === "'" && !/^(?:[^\\]|\\['"\\nrt])*$/.test(raw.slice(1, -1))) throw new Error();
      value = raw[0] === '"' ? JSON.parse(raw) : raw.slice(1, -1).replace(/\\(['"\\nrt])/g, (_, c) => ({ n: "\n", r: "\r", t: "\t" }[c] ?? c));
    } catch (_) { throw new Error("Invalid quoted Selenium locator."); }
    if (!value || /[\x00-\x1f\x7f]/.test(value)) throw new Error("Selenium locator must be non-empty and cannot contain control characters.");
    const method = match[1];
    const byName = method === 'cssSelector' ? 'css' : method;
    let pw;
    if (method === 'linkText' || method === 'partialLinkText') {
      pw = `page.getByRole("link", { name: ${quote(value)}, exact: ${method === 'linkText'} })`;
    } else {
      const selector = method === 'xpath' ? 'xpath=' + value : method === 'id' ? `[id=${quote(value)}]` : method === 'name' ? `[name=${quote(value)}]` : method === 'className' ? `[class~=${quote(value)}]` : method === 'tagName' ? `*:is(${value})` : value;
      if (method === 'tagName' && !/^[A-Za-z][A-Za-z0-9-]*$/.test(value)) throw new Error("Invalid tag name.");
      if (method === 'className' && /\s/.test(value)) throw new Error("Selenium className must be a single class.");
      pw = `page.locator(${quote(selector)})`;
    }
    return { pw, by: `By.${byName}(${quote(value)})` };
  }
  DI.seleniumLocator = seleniumLocator;
  // Each line is parsed as data; annotations accept only one literal strategy.
  function convertBatchLocator(input) {
    const line = String(input).trim();
    if (!line) throw new Error('Enter a locator.');
    if (line.startsWith('@FindBy')) {
      const match = line.match(/^@FindBy\(\s*(css|xpath|id|name|className|tagName|linkText|partialLinkText)\s*=\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')\s*\)$/);
      if (!match) throw new Error('Enter a single literal @FindBy strategy.');
      return seleniumLocator(`By.${match[1]}(${match[2]})`).pw;
    }
    if (/^(?:By\.|driver\.find|\(\s*By\.)/.test(line)) return seleniumLocator(line).pw;
    return `page.locator(${quote(/^(?:\/|\.\/|\(\s*\/)/.test(line) ? 'xpath=' + line : line)})`;
  }
  DI.convertBatchLocator = convertBatchLocator;

  // Accept locator calls and literal arguments only; generated code must not
  // splice arbitrary JavaScript from a pasted expression into a test.
  function validPlaywrightLocator(source, onMethod = () => {}) {
    const token = /\s*(?:('(?:\\.|[^'\\\r\n])*'|"(?:\\.|[^"\\\r\n])*"|\/(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\\[\r\n])+\/[dgimsuvy]*|\d+|[A-Za-z_$][\w$]*|[.(),:{}]))/gy;
    const tokens = [];
    let pos = 0;
    while (pos < source.length) {
      if (/^\s*$/.test(source.slice(pos))) break;
      token.lastIndex = pos;
      const match = token.exec(source);
      if (!match) return false;
      if (match[1][0] === '/') {
        const end = match[1].lastIndexOf('/');
        const pattern = match[1].slice(1, end);
        const flags = match[1].slice(end + 1);
        if (!safeRegex(pattern, flags)) return false;
        try { new RegExp(pattern, flags); } catch (_) { return false; }
      }
      tokens.push(match[1]); pos = token.lastIndex;
    }
    let i = 0;
    const take = value => tokens[i] === value && (++i, true);
    const methods = new Set(['locator', 'frameLocator', 'getByRole', 'getByText', 'getByLabel', 'getByPlaceholder', 'getByAltText', 'getByTitle', 'getByTestId', 'first', 'last', 'nth', 'filter']);
    const keys = new Set(['name', 'exact', 'hasText', 'hasNotText', 'checked', 'disabled', 'selected', 'expanded', 'pressed', 'level', 'includeHidden']);
    const literal = () => {
      const t = tokens[i];
      if (!t) return false;
      if (take('{')) {
        if (take('}')) return true;
        do {
          if (!keys.has(tokens[i++]) || !take(':') || !literal()) return false;
          if (take('}')) return true;
        } while (take(','));
        return false;
      }
      // Tokenization has already validated strings, numbers and regex literals.
      if (t[0] === "'" || t[0] === '"' || t[0] === '/' || /^\d+$/.test(t) || t === 'true' || t === 'false') { i++; return true; }
      return false;
    };
    if (!take('page')) return false;
    let calls = 0;
    while (take('.')) {
      const method = tokens[i++];
      if (!methods.has(method) || !take('(')) return false;
      if (!take(')')) {
        do { if (!literal()) return false; } while (take(','));
        if (!take(')')) return false;
      }
      onMethod(method);
      calls++;
    }
    return calls > 0 && i === tokens.length;
  }
  DI.validPlaywrightLocator = validPlaywrightLocator;
  function generate(steps, output, startUrl = "", testIdAttribute = "data-testid") {
    const url = String(startUrl).trim();
    if (url) {
      try {
        const parsed = new URL(url);
        if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error();
      } catch (_) { throw new Error("Enter a complete http:// or https:// starting URL."); }
    }
    const lines = [];
    const testIds = new Set();
    for (const step of steps) {
      if (!actions.has(step.action) || !["css", "xpath", "playwright", "selenium"].includes(step.type) || !step.locator.trim()) throw new Error("Each step needs a valid action and locator.");
      if (step.action === "count" && (!/^\d+$/.test(String(step.value)) || !Number.isSafeInteger(Number(step.value)))) throw new Error("Count must be a non-negative safe integer.");
      const value = quote(step.value);
      if (output === "playwright") {
        const loc = step.type === "selenium" ? seleniumLocator(step.locator).pw : step.type === "playwright" ? step.locator.trim() : `page.locator(${quote(step.type === "xpath" ? "xpath=" + step.locator : step.locator)})`;
        let usesTestId = false;
        if (step.type === "playwright" && !validPlaywrightLocator(loc, method => { if (method === "getByTestId") usesTestId = true; })) throw new Error("Enter a Playwright locator using supported calls and literal arguments only.");
        if (usesTestId) {
          const attr = String(step.testIdAttribute ?? testIdAttribute ?? 'data-testid').trim();
          if (!attr || /[\x00-\x1f\x7f]/.test(attr)) throw new Error('Enter a valid test ID attribute.');
          testIds.add(attr);
          if (testIds.size > 1) throw new Error('Steps use conflicting test ID attributes; use the same attribute for all test ID locators.');
        }
        const methods = { click: "click()", fill: `fill(${value})`, press: `press(${value})`, hover: "hover()", check: "check()", uncheck: "uncheck()", select: `selectOption(${value})` };
        const assertions = { visible: "toBeVisible()", hidden: "toBeHidden()", text: `toHaveText(${value})`, value: `toHaveValue(${value})`, checked: "toBeChecked()", enabled: "toBeEnabled()", count: `toHaveCount(${Number(step.value)})` };
        lines.push(methods[step.action] ? `  await ${loc}.${methods[step.action]};` : `  await expect(${loc}).${assertions[step.action]};`);
      } else {
        if (step.type === "playwright") throw new Error("Selenium output requires CSS or XPath locators. Replace Playwright-only locators before converting.");
        const by = step.type === "selenium" ? seleniumLocator(step.locator).by : `By.${step.type === "xpath" ? "xpath" : "css"}(${quote(step.locator)})`;
        const el = `await driver.findElement(${by})`;
        const elem = `(${el})`;
        const code = {
          click: `await ${elem}.click();`, hover: `await driver.actions().move({ origin: ${elem} }).perform();`,
          fill: `await ${elem}.clear();\n  await ${elem}.sendKeys(${value});`, press: `await ${elem}.sendKeys(${/^(Enter|Tab|Escape|Backspace|Delete|ArrowUp|ArrowDown|ArrowLeft|ArrowRight)$/.test(step.value) ? `Key.${({ Enter: "ENTER", Tab: "TAB", Escape: "ESCAPE", Backspace: "BACK_SPACE", Delete: "DELETE", ArrowUp: "ARROW_UP", ArrowDown: "ARROW_DOWN", ArrowLeft: "ARROW_LEFT", ArrowRight: "ARROW_RIGHT" })[step.value]}` : value});`,
          check: `if (!(await ${elem}.isSelected())) await ${elem}.click();`, uncheck: `if (await ${elem}.isSelected()) await ${elem}.click();`,
          select: `await new Select(${elem}).selectByValue(${value});`, visible: `assert.equal(await ${elem}.isDisplayed(), true);`,
          hidden: `assert.equal((await driver.findElements(${by})).length === 0 || !(await ${elem}.isDisplayed()), true);`,
          text: `assert.equal(await ${elem}.getText(), ${value});`, value: `assert.equal(await ${elem}.getAttribute("value"), ${value});`,
          checked: `assert.equal(await ${elem}.isSelected(), true);`, enabled: `assert.equal(await ${elem}.isEnabled(), true);`,
          count: `assert.equal((await driver.findElements(${by})).length, ${Number(step.value)});`
        };
        lines.push("  " + code[step.action]);
      }
    }
    if (output === "playwright") {
      const attr = testIds.values().next().value;
      return `const { test, expect } = require('@playwright/test');\n\n${attr && attr !== 'data-testid' ? `test.use({ testIdAttribute: ${quote(attr)} });\n\n` : ''}test('generated test', async ({ page }) => {\n  ${url ? `await page.goto(${quote(url)});` : "// Navigate to your application before running the steps."}\n${lines.join("\n")}\n});\n`;
    }
    return `const { Builder, By, Key } = require('selenium-webdriver');\nconst { Select } = require('selenium-webdriver/lib/select');\nconst assert = require('node:assert/strict');\n\n(async () => {\n  const driver = await new Builder().forBrowser('chrome').build();\n  try {\n    ${url ? `await driver.get(${quote(url)});` : "// Navigate to your application before running the steps."}\n${lines.map(line => '  ' + line).join("\n")}\n  } finally {\n    await driver.quit();\n  }\n})();\n`;
  }
  DI.generateTest = generate;
  DI.initStudio = (getCurrent, getTestId, validateBatch) => {
    const $ = id => document.getElementById('studio-' + id);
    if (!$('add')) return;
    const steps = [];
    let currentLocator = null;
    const urlLabel = document.createElement('label');
    urlLabel.textContent = 'Starting URL (optional)';
    const urlInput = document.createElement('input');
    urlInput.id = 'studio-url'; urlInput.type = 'url';
    urlInput.placeholder = 'Full HTTP or HTTPS address';
    urlLabel.appendChild(urlInput);
    $('locator').closest('label').before(urlLabel);
    const render = () => {
      $('steps').replaceChildren();
      steps.forEach((step, index) => {
        const li = document.createElement('li');
        li.append(document.createTextNode(`${step.action}: ${step.locator}${needsValue.has(step.action) ? ' → ' + step.value : ' '} `));
        for (const [label, offset] of [['Move up', -1], ['Move down', 1]]) {
          const move = document.createElement('button'); move.type = 'button'; move.textContent = label;
          move.setAttribute('aria-label', `${label} step ${index + 1}`);
          move.disabled = index + offset < 0 || index + offset >= steps.length;
          move.addEventListener('click', () => {
            const target = index + offset;
            [steps[index], steps[target]] = [steps[target], steps[index]];
            render();
          });
          li.append(move);
        }
        const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = 'Remove';
        remove.setAttribute('aria-label', `Remove step ${index + 1}`);
        remove.addEventListener('click', () => { steps.splice(index, 1); render(); });
        li.append(remove); $('steps').append(li);
      });
      try { $('code').value = generate(steps, $('output').value, urlInput.value, typeof getTestId === 'function' ? getTestId() : undefined); $('status').textContent = ''; }
      catch (error) { $('code').value = ''; $('status').textContent = error.message; }
    };
    const addStep = (input) => {
      const step = { ...input };
      let usesTestId = false;
      if (step.type === 'playwright') validPlaywrightLocator(step.locator, method => { if (method === 'getByTestId') usesTestId = true; });
      if (usesTestId && step.testIdAttribute == null) step.testIdAttribute = currentLocator && currentLocator.locator === step.locator && currentLocator.type === step.type
        ? currentLocator.testIdAttribute : (typeof getTestId === 'function' ? getTestId() : 'data-testid');
      try { generate([...steps, step], 'playwright'); steps.push(step); render(); return true; }
      catch (error) { $('status').textContent = error.message; return false; }
    };
    $('add').addEventListener('click', () => addStep({ locator: $('locator').value.trim(), type: $('type').value, action: $('action').value, value: $('value').value }));
    $('current').addEventListener('click', () => {
      const current = typeof getCurrent === 'function' ? getCurrent() : null;
      if (!current || !current.locator) { $('status').textContent = 'Select an element first.'; return; }
      $('locator').value = current.locator; $('type').value = current.type; $('locator').focus();
      currentLocator = { locator: current.locator.trim(), type: current.type, testIdAttribute: current.testIdAttribute ?? (typeof getTestId === 'function' ? getTestId() : 'data-testid') };
      $('converted').value = '';
      $('status').textContent = 'Current selection added to the locator field.';
    });
    $('convert').addEventListener('click', () => {
      try { $('converted').value = seleniumLocator($('locator').value).pw; $('status').textContent = 'Selenium locator converted.'; }
      catch (error) { $('converted').value = ''; $('status').textContent = error.message; }
    });
    let batchVersion = 0;
    let batchConverted = [];
    const clearBatchResults = () => {
      batchConverted = [];
      batchVersion++;
      $('batch-copy').disabled = true;
      $('batch-results').replaceChildren();
    };
    clearBatchResults();
    const resetPage = () => { clearBatchResults(); $('batch').value = ''; };
    $('batch').addEventListener('input', clearBatchResults);
    $('batch-convert').addEventListener('click', async () => {
      clearBatchResults();
      const version = batchVersion;
      const lines = $('batch').value.split(/\r?\n/);
      if (lines.length > 200) { $('batch-results').textContent = 'Batch limit is 200 lines.'; return; }
      for (const [index, line] of lines.entries()) {
        if (!line.trim()) continue;
        const item = document.createElement('li');
        $('batch-results').append(item);
        try {
          const locator = convertBatchLocator(line);
          item.textContent = `Line ${index + 1}: ${locator} — validating…`;
          if (typeof validateBatch !== 'function') { item.textContent = `Line ${index + 1}: ${locator} — validation unavailable`; continue; }
          const result = await validateBatch(locator);
          if (version !== batchVersion) return;
          const valid = result && typeof result.count === 'number' && (!result.error || result.error === 'No elements matched');
          if (valid) batchConverted.push(locator);
          const status = valid
            ? `${result.count} match${result.count === 1 ? '' : 'es'}` : (result?.error || 'Validation unavailable');
          const alternative = typeof result?.recommendation === 'string' && validPlaywrightLocator(result.recommendation)
            ? ` — Alternative: ${result.recommendation}` : '';
          item.textContent = `Line ${index + 1}: ${locator} — ${status}${alternative}`;
        } catch (error) {
          if (version !== batchVersion) return;
          item.textContent = `Line ${index + 1}: ${error.message || 'Validation failed'}`;
        }
      }
      $('batch-copy').disabled = !batchConverted.length;
    });
    $('batch-copy').addEventListener('click', async () => {
      if (!batchConverted.length) { $('status').textContent = 'No converted rows to copy.'; return; }
      try { await navigator.clipboard.writeText(batchConverted.join('\n')); $('status').textContent = 'Converted rows copied; invalid rows omitted.'; }
      catch (_) { $('status').textContent = 'Could not copy converted rows.'; }
    });
    $('locator').addEventListener('input', () => { currentLocator = null; $('converted').value = ''; });
    $('type').addEventListener('change', () => { currentLocator = null; });
    $('copy-converted').addEventListener('click', async () => {
      if (!$('converted').value) return;
      try { await navigator.clipboard.writeText($('converted').value); $('status').textContent = 'Converted locator copied.'; }
      catch (_) { $('status').textContent = 'Could not copy; select the converted locator and copy it manually.'; }
    });
    urlInput.addEventListener('input', render);
    $('output').addEventListener('change', render);
    $('clear').addEventListener('click', () => { steps.length = 0; render(); });
    $('copy').addEventListener('click', async () => {
      if (!$('code').value) return;
      try { await navigator.clipboard.writeText($('code').value); $('status').textContent = 'Test copied.'; }
      catch (_) { $('status').textContent = 'Could not copy; select the generated test and copy it manually.'; }
    });
    render();
    return { resetPage, addPlaywrightStep: (locator, action, testIdAttribute) => addStep({ type: 'playwright', locator, action, value: $('value').value, testIdAttribute }) };
  };
})();
