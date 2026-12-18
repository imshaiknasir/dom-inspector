/* Selection recording and bulk XPath checks for the panel. */
(() => {
  "use strict";
  const DI = (globalThis.DIPanel = globalThis.DIPanel || {});

  // Scan quoted strings without evaluating the supplied script. Dynamic template
  // literals are skipped because they cannot be checked as static expressions.
  function extractXPaths(script, diagnostics) {
    const found = new Map();
    const source = String(script || "");
    let line = 1, cursor = 0;
    const locations = new Map();
    if (diagnostics) diagnostics.dynamicLines = [];
    for (let i = 0; i < source.length; i++) {
      const quote = source[i];
      // Comments are not executable locator literals. Skip their quotes as well
      // so an apostrophe in a comment cannot consume a later real string.
      if (quote === '/' && source[i + 1] === '/') {
        const end = source.indexOf('\n', i + 2);
        i = end < 0 ? source.length : end - 1;
        continue;
      }
      if (quote === '/' && source[i + 1] === '*') {
        const end = source.indexOf('*/', i + 2);
        i = end < 0 ? source.length : end + 1;
        continue;
      }
      if (quote === '#' && (i === 0 || /\s/.test(source[i - 1]))) {
        const end = source.indexOf('\n', i + 1);
        i = end < 0 ? source.length : end - 1;
        continue;
      }
      if (!['"', "'", '`'].includes(quote)) continue;
      while (cursor < i) if (source[cursor++] === "\n") line++;
      const prefix = source.slice(Math.max(0, i - 200), i);
      let value = "", closed = false, dynamic = false;
      for (i++; i < source.length; i++) {
        const ch = source[i];
        if (ch === "\\" && i + 1 < source.length) {
          const next = source[++i];
          const escapes = { n: "\n", r: "\r", t: "\t", "\\": "\\", '"': '"', "'": "'", '`': '`' };
          value += Object.hasOwn(escapes, next) ? escapes[next] : "\\" + next;
        } else if (ch === quote) { closed = true; break; }
        else { if (quote === '`' && ch === '$' && source[i + 1] === '{') dynamic = true; value += ch; }
      }
      value = value.trim();
      const explicit = /^xpath=/i.test(value) || /(?:\bBy\s*\.\s*xpath|\bfind_element\s*\(\s*By\s*\.\s*XPATH\s*,|@FindBy\s*\(\s*xpath\s*=)\s*\(?\s*$/i.test(prefix);
      value = value.replace(/^xpath=/i, "");
      if (!explicit && /^\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:[:/?#]|$)/i.test(value)) continue;
      if (diagnostics && dynamic && (explicit || value.startsWith("//"))) diagnostics.dynamicLines.push(line);
      if (closed && !dynamic && value && (explicit || /^(?:\/\/|\.\/|\(\s*\/\/|\/html(?:\[|\/|$))/i.test(value))) {
        if (diagnostics) {
          if (!locations.has(value)) locations.set(value, new Set());
          locations.get(value).add(line);
        }
        found.set(value, (found.get(value) || 0) + 1);
      }
    }
    if (diagnostics) diagnostics.locations = locations;
    return Array.from(found, ([xpath, occurrences]) => ({ xpath, occurrences }));
  }

  // Extract only locator-producing Playwright chains, never evaluating the script.
  function playwrightLocators(source) {
    const results = [];
    const methods = /^(?:locator|frameLocator|contentFrame|getByRole|getByText|getByLabel|getByPlaceholder|getByTestId|getByTitle|getByAltText|filter|nth|first|last|and|or|within)$/;
    const actions = /^(?:click|dblclick|fill|check|uncheck|selectOption|press|hover|focus|blur|waitFor|count|isVisible|textContent|innerText|toBeVisible|toHaveText|toHaveCount)$/;
    function quotedEnd(start) {
      const quote = source[start];
      for (let j = start + 1; j < source.length; j++) {
        if (source[j] === "\\") { j++; continue; }
        if (source[j] === quote) return j + 1;
      }
      return source.length;
    }
    function callEnd(start) {
      let depth = 0;
      for (let j = start; j < source.length; j++) {
        const ch = source[j];
        if (ch === '"' || ch === "'" || ch === '`') { j = quotedEnd(j) - 1; continue; }
        if (ch === '/' && source[j + 1] === '*') {
          const end = source.indexOf('*/', j + 2);
          if (end < 0) return -1;
          j = end + 1; continue;
        }
        if (ch === '/' && source[j + 1] === '/') return -1;
        if (ch === '(') depth++;
        if (ch === ')' && --depth === 0) return j + 1;
      }
      return -1;
    }
    for (let i = 0; i < source.length; i++) {
      const ch = source[i];
      if (ch === '"' || ch === "'" || ch === '`') { i = quotedEnd(i) - 1; continue; }
      if (ch === '/' && source[i + 1] === '/') break;
      if (ch === '/' && source[i + 1] === '*') {
        const end = source.indexOf('*/', i + 2);
        if (end < 0) break;
        i = end + 1; continue;
      }
      if (!source.startsWith('page.', i) || (i && /[\w$.]/.test(source[i - 1]))) continue;
      let end = i + 4, hasLocator = false;
      while (end < source.length) {
        const match = source.slice(end).match(/^\.([A-Za-z][\w]*)\s*\(/);
        if (!match || actions.test(match[1])) break;
        // Never report a healthy prefix if a later locator call is unknown.
        if (!methods.test(match[1])) return [];
        const next = callEnd(end + match[0].length - 1);
        if (next < 0) return [];
        if (!['frameLocator', 'filter', 'nth', 'first', 'last'].includes(match[1])) hasLocator = true;
        end = next;
      }
      if (hasLocator) { results.push(source.slice(i, end)); i = end - 1; }
    }
    return results;
  }

  // Preserve locator lines as entered; only unwrap XPath literals from script
  // statements. In particular, Playwright expressions remain whole locators.
  function parseHealInput(input) {
    return String(input || "").split(/\r?\n/).map(line => line.trim()).filter(Boolean).flatMap(line => {
      if (/^(?:\/\/|\.\/|\(\s*\/|getBy|locator\()/.test(line)) return [line];
      const playwright = playwrightLocators(line);
      if (playwright.length) return playwright;
      if (/\bpage\./.test(line)) return [line];
      if (!/\b(?:By\s*\.\s*xpath|find_?element|findElement|evaluate|const|let|var)\b|@FindBy\s*\(/i.test(line)) return [line];
      const expressions = extractXPaths(line);
      return expressions.length ? expressions.flatMap(item => Array(item.occurrences).fill(item.xpath)) : [line];
    });
  }

  function nameFor(raw, used) {
    let base = String(raw).replace(/[^a-zA-Z0-9_$]+(.)?/g, (_, c) => c ? c.toUpperCase() : "").replace(/^[^a-zA-Z_$]+/, "") || "element";
    base = base[0].toLowerCase() + base.slice(1);
    let name = base, n = 2;
    while (used.has(name)) name = base + n++;
    used.add(name);
    return name;
  }
  // Accept only generated locator/frameLocator chains and reconstruct their
  // quoted arguments. Never embed page-provided text as executable code.
  function safePlaywright(code) {
    const source = String(code || "");
    if (!source.startsWith("page.")) return null;
    let rest = source.slice(4), output = "page", hasLocator = false;
    while (rest) {
      const m = rest.match(/^\.(locator|frameLocator)\(\s*(["'])((?:\\.|(?!\2)[^\\])*)\2\s*\)/);
      if (m) {
        // JSON strings are generated for ordinary XPath locators; support all
        // JSON escapes while rejecting unknown escapes in single-quoted chains.
        let decoded;
        try {
          if (m[2] === '"') decoded = JSON.parse('"' + m[3] + '"');
          else {
            if (!/^(?:[^\\]|\\(?:[\\'"nrtbf/]|u[0-9a-fA-F]{4}))*$/.test(m[3])) return null;
            decoded = m[3].replace(/\\(u[0-9a-fA-F]{4}|[\\'"nrtbf/])/g, (_, c) =>
              c[0] === "u" ? String.fromCharCode(parseInt(c.slice(1), 16)) : ({ n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" })[c] || c);
          }
        } catch { return null; }
        output += "." + m[1] + "(" + JSON.stringify(decoded) + ")";
        if (m[1] === "locator") hasLocator = true;
        rest = rest.slice(m[0].length); continue;
      }
      const nth = rest.match(/^\.nth\((\d+)\)/);
      if (!nth) return null;
      output += `.nth(${nth[1]})`; rest = rest.slice(nth[0].length);
    }
    return hasLocator ? output : null;
  }
  // The table, JS class and CSV must agree on reserved names and collisions.
  function pomRows(entries) {
    const used = new Set(["page", "prototype", "then", ...Object.getOwnPropertyNames(Object.prototype)]);
    return entries.map(entry => [nameFor(entry.name || "element", used),
      safePlaywright(entry.code) || `page.locator(${JSON.stringify(entry.xpath || "")})`]);
  }
  const classKeywords = new Set("abstract any as asserts async await bigint boolean break case catch class const constructor continue debugger declare default delete do else enum export extends false finally for from function get if implements import in infer instanceof interface is keyof let module namespace never new null number object of package private protected public readonly require return set static string super switch symbol this throw true try type typeof undefined unique unknown var void while with yield arguments eval".split(" "));
  function validClassName(name) {
    return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) && !classKeywords.has(name) && !["Page", "Locator"].includes(name);
  }
  function renderPOM(entries, options = {}) {
    const className = validClassName(options.className || "") ? options.className : "PageObjects";
    const typescript = options.language === "typescript";
    const rows = pomRows(entries);
    const fields = rows.map(([name, locator]) => `    this.${name} = ${locator};`);
    const declarations = typescript ? ["  readonly page: Page;", ...rows.map(([name]) => `  readonly ${name}: Locator;`)] : [];
    return [...(typescript ? ['import type { Page, Locator } from "@playwright/test";', ""] : []),
      `export class ${className} {`, ...declarations,
      `  constructor(page${typescript ? ": Page" : ""}) {`, "    this.page = page;",
      ...fields, "  }", "}", ""].join("\n");
  }
  // Quote every field and neutralize spreadsheet formulas, including those
  // preceded by whitespace or control characters. URLs are intentionally omitted.
  function csvCell(value) {
    let text = String(value ?? "");
    if (/^[\s\u0000-\u001f]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  }
  function renderPOMCSV(entries) {
    const rows = pomRows(entries);
    return [["Name", "Playwright locator"], ...rows].map(row => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }
  // Minimal uncompressed ZIP with inline string cells. Strings are never
  // emitted as formulas, including values beginning with =, +, - or @.
  function renderPOMXLSX(entries) {
    const encoder = new TextEncoder();
    const xml = value => String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const rows = [["Name", "Playwright locator"], ...pomRows(entries)];
    const sheet = rows.map((row, i) => `<row r="${i + 1}">${row.map((cell, j) =>
      `<c r="${j ? 'B' : 'A'}${i + 1}" t="inlineStr"><is><t xml:space="preserve">${xml(cell)}</t></is></c>`).join("")}</row>`).join("");
    const files = [
      ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'],
      ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Page objects" sheetId="1" r:id="rId1"/></sheets></workbook>'],
      ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'],
      ['xl/worksheets/sheet1.xml', `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheet}</sheetData></worksheet>`]
    ];
    const pieces = [], central = [];
    let offset = 0;
    const header = size => { const bytes = new Uint8Array(size); return [bytes, new DataView(bytes.buffer)]; };
    for (const [path, contents] of files) {
      const name = encoder.encode(path), data = encoder.encode(contents);
      let crc = 0xffffffff;
      for (const byte of data) {
        crc ^= byte;
        for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
      }
      crc = (crc ^ 0xffffffff) >>> 0;
      const [local, l] = header(30);
      l.setUint32(0, 0x04034b50, true); l.setUint16(4, 20, true);
      l.setUint32(14, crc, true); l.setUint32(18, data.length, true); l.setUint32(22, data.length, true); l.setUint16(26, name.length, true);
      const [directory, d] = header(46);
      d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); d.setUint16(6, 20, true);
      d.setUint32(16, crc, true); d.setUint32(20, data.length, true); d.setUint32(24, data.length, true);
      d.setUint16(28, name.length, true); d.setUint32(42, offset, true);
      pieces.push(local, name, data); central.push(directory, name);
      offset += local.length + name.length + data.length;
    }
    const centralSize = central.reduce((sum, part) => sum + part.length, 0);
    const [end, e] = header(22);
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, centralSize, true); e.setUint32(16, offset, true);
    const result = new Uint8Array(offset + centralSize + end.length);
    let position = 0;
    for (const part of [...pieces, ...central, end]) { result.set(part, position); position += part.length; }
    return result;
  }
  function initMaintenance({ getPayload, testXPath, copyText, toast, scanPage }) {
    const $ = id => document.getElementById(id);
    const entries = [];
    let recording = false;
    let generation = 0;
    let scanGeneration = 0;
    function pomOptions() {
      return { className: $("di-pom-class")?.value.trim() || "PageObjects", language: $("di-pom-language")?.value };
    }
    function render() {
      const options = pomOptions();
      $("di-pom-output").value = renderPOM(entries, options);
      const nameHint = $("di-pom-class-status");
      if (nameHint) nameHint.textContent = validClassName(options.className) ? "" : "Invalid class name; using PageObjects. Use a valid JavaScript identifier.";
      const body = $("di-pom-rows");
      if (body) {
        $("di-pom-table").hidden = !entries.length;
        body.replaceChildren();
        pomRows(entries).forEach(([name, locator], index) => {
          const row = body.insertRow();
          row.insertCell().textContent = name;
          row.insertCell().textContent = locator;
          const remove = document.createElement("button");
          remove.type = "button";
          remove.className = "btn small";
          remove.textContent = "Remove";
          remove.setAttribute("aria-label", "Remove recorded field " + name);
          remove.addEventListener("click", () => {
            entries.splice(index, 1);
            render();
            (body.rows[Math.min(index, entries.length - 1)]?.querySelector("button") || $("di-pom-add")).focus();
          });
          row.insertCell().appendChild(remove);
        });
      }
      $("di-pom-count").textContent = `${entries.length} recorded`;
      $("di-pom-record").textContent = recording ? "Stop recording" : "Start recording";
      $("di-pom-record").setAttribute("aria-pressed", String(recording));
    }
    function onSelection(payload) {
      if (!recording || !payload) return;
      if (payload.insights?.closed) { toast("Cannot record inside a closed shadow root", "bad"); return; }
      if (payload.frame?.crossOrigin) { toast("Cannot record an incomplete frame path", "bad"); return; }
      const special = (payload.frame && (payload.frame.depth || payload.frame.crossOrigin)) || (payload.shadow && payload.shadow.inShadow);
      let code;
      if (special) {
        const candidate = (payload.playwright || []).filter(item => item && item.count === 1 && (!(payload.shadow && payload.shadow.inShadow) || item.type === "locator+shadow"))
          .map(item => safePlaywright(item.selector)).find(value => value && (!(payload.frame && (payload.frame.depth || payload.frame.crossOrigin)) || value.includes(".frameLocator(")));
        if (!candidate) { toast("No unique supported Playwright locator for this selection", "bad"); return; }
        code = candidate;
      } else {
        const best = payload.xpath && payload.xpath.best;
        if (!best || !best.xpath || best.count !== 1) { toast("No unique XPath available for this selection", "bad"); return; }
        code = `page.locator(${JSON.stringify(best.xpath)})`;
      }
      if (entries.some(e => e.code === code && (!e.url || e.url === payload.url))) return;
      const el = payload.element || {};
      entries.push({ name: el.id || el.name || el.tag || "element", code, url: payload.url || "" });
      render();
    }
    $("di-pom-record").addEventListener("click", () => { recording = !recording; render(); });
    $("di-pom-add").addEventListener("click", () => {
      const payload = getPayload();
      if (!payload) { toast("Pick an element first", "bad"); return; }
      const was = recording; recording = true; onSelection(payload); recording = was; render();
    });
    const scanButton = $("di-pom-scan");
    const scanStatus = $("di-pom-scan-status");
    scanButton?.addEventListener("click", async () => {
      const token = ++scanGeneration;
      scanButton.disabled = true;
      if (scanStatus) scanStatus.textContent = "Scanning page controls…";
      try {
        if (typeof scanPage !== "function") throw new Error("Page scan is unavailable.");
        const result = await scanPage($("di-pom-deep")?.checked === true);
        if (!Array.isArray(result?.entries)) throw new Error("No scan response from this page.");
        if (token !== scanGeneration) return;
        let added = 0, repeated = 0, invalid = 0;
        for (const item of Array.isArray(result?.entries) ? result.entries.slice(0, 100) : []) {
          const code = safePlaywright(item?.code);
          if (!code) { invalid++; continue; }
          if (entries.some(entry => entry.code === code)) { repeated++; continue; }
          entries.push({ name: typeof item.name === "string" ? item.name : "element", code });
          added++;
        }
        render();
        if (scanStatus) scanStatus.textContent = `Added ${added} field${added === 1 ? "" : "s"}. Skipped ${(Number(result?.skipped) || 0) + invalid} controls.${result?.truncated ? " Scan limited to 100 controls." : ""}` +
          (result.budgetExceeded ? " Stopped at 15,000 elements. Incomplete document skipped." : "") +
          (result.skippedFrames ? ` Skipped ${result.skippedFrames} hidden, unavailable or over-limit frames.` : "") +
          (repeated ? ` ${repeated} already recorded. Identical paths can point to different controls on other pages. Export and clear before scanning another page.` : "");
      } catch (error) {
        if (token === scanGeneration && scanStatus) scanStatus.textContent = "Scan failed: " + (error?.message || "No response");
      } finally {
        if (token === scanGeneration) scanButton.disabled = false;
      }
    });
    $("di-pom-clear").addEventListener("click", () => {
      scanGeneration++;
      if (scanButton) scanButton.disabled = false;
      if (scanStatus) scanStatus.textContent = "";
      entries.length = 0; render();
    });
    $("di-pom-class")?.addEventListener("input", render);
    $("di-pom-language")?.addEventListener("change", render);
    $("di-pom-copy").addEventListener("click", () => copyText(renderPOM(entries, pomOptions()), "Copied page object"));
    $("di-pom-export").addEventListener("click", () => {
      const options = pomOptions();
      const url = URL.createObjectURL(new Blob([renderPOM(entries, options)], { type: "text/plain;charset=utf-8" }));
      const link = document.createElement("a"); link.href = url; link.download = options.language === "typescript" ? "page-objects.ts" : "page-objects.js"; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    $("di-pom-export-xlsx")?.addEventListener("click", () => {
      const url = URL.createObjectURL(new Blob([renderPOMXLSX(entries)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const link = document.createElement("a"); link.href = url; link.download = "page-objects.xlsx"; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    $("di-pom-export-csv")?.addEventListener("click", () => {
      const url = URL.createObjectURL(new Blob([renderPOMCSV(entries)], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a"); link.href = url; link.download = "page-objects.csv"; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    $("di-xpath-script").addEventListener("input", () => {
      generation++;
      $("di-xpath-results").replaceChildren();
    });
    $("di-xpath-check").addEventListener("click", async () => {
      const token = ++generation;
      const diagnostics = {};
      const rows = extractXPaths($("di-xpath-script").value, diagnostics);
      const output = $("di-xpath-results"); output.replaceChildren();
      if (rows.length > 500) { output.textContent = "Check up to 500 distinct expressions at a time."; return; }
      if (diagnostics.dynamicLines.length) {
        output.textContent = "Skipped dynamic XPath templates on lines " + diagnostics.dynamicLines.slice(0, 20).join(", ") +
          (diagnostics.dynamicLines.length > 20 ? "…" : ".");
      }
      if (!rows.length) { output.textContent += " No static quoted XPath expressions found."; return; }
      for (const row of rows) {
        if (token !== generation) return;
        const line = document.createElement("div"); line.textContent = `${row.xpath} — checking…`; output.appendChild(line);
        try {
          const result = await testXPath(row.xpath);
          if (token !== generation) return;
          const noMatch = result?.count === 0 && (!result.error || result.error === "No elements matched");
          const status = result?.ok || noMatch
            ? `${result.count} page match${result.count === 1 ? "" : "es"}`
            : `invalid: ${result?.error || "no response"}`;
          const lines = [...diagnostics.locations.get(row.xpath)];
          line.textContent = `${row.xpath} — ${row.occurrences} in script · ${status} · line${lines.length === 1 ? "" : "s"} ${lines.join(", ")}`;
        } catch (error) { if (token !== generation) return; line.textContent = `${row.xpath} — check failed: ${error.message || error}`; }
        const copy = document.createElement("button");
        copy.type = "button";
        copy.className = "btn small subtle";
        copy.textContent = "Copy XPath";
        copy.setAttribute("aria-label", `Copy XPath ${row.xpath}`);
        copy.style.marginLeft = "8px";
        copy.addEventListener("click", () => copyText(row.xpath, "Copied XPath"));
        line.appendChild(copy);
      }
    });
    render();
    function resetPage() {
      generation += 1;
      scanGeneration += 1;
      if (scanButton) scanButton.disabled = false;
      if (scanStatus) scanStatus.textContent = "";
      recording = false;
      $("di-xpath-results").replaceChildren();
      render();
    }
    return { onSelection, resetPage };
  }
  // XPath 1.0 has no case conversion or backslash escapes. Build literals
  // using concat when both quote characters occur in the supplied text.
  function xpathTextLiteral(value) {
    if (!value.includes("'")) return "'" + value + "'";
    if (!value.includes('"')) return '"' + value + '"';
    return 'concat(' + value.split("'").map(part => "'" + part + "'").join(', "\'", ') + ')';
  }
  function caseInsensitiveXPath(text) {
    const value = String(text ?? '');
    if (!value || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)) throw new Error('Enter non-empty text without XML control characters.');
    const folded = value.replace(/[A-Z]/g, ch => ch.toLowerCase());
    return `//*[translate(string(.), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz') = ${xpathTextLiteral(folded)}]`;
  }
  function xpathStabilityAdvice(xpath) {
    const source = String(xpath ?? '').trim();
    if (!source) return ['Enter an XPath to review.'];
    // Ignore literal contents when looking for structural patterns.
    const structure = source.replace(/'[^']*'|"[^"]*"/g, '');
    const advice = [];
    if (/^\/(?!\/)/.test(structure)) advice.push('Absolute paths can break when the page structure changes; prefer a relative path anchored to a stable attribute.');
    if (/\[\s*\d+\s*\]|\bposition\s*\(/.test(structure)) advice.push('Positional predicates can change when elements are inserted or reordered.');
    if (/@(?:id|class)\s*=\s*['"][^'"]*(?:\d{5,}|[a-f0-9]{8}-[a-f0-9-]{13,})/i.test(source)) advice.push('This attribute may contain a generated identifier; check that it stays stable across page loads.');
    if (/\btext\s*\(|normalize-space\s*\(/.test(structure)) advice.push('Text-based selectors can change with localization or copy edits.');
    if (/\/\*|\/\/\*/.test(structure)) advice.push('Broad wildcard paths may match multiple elements; check the match count.');
    if (!advice.length) advice.push('No common stability warnings found; verify the match count and behavior across page changes.');
    return advice;
  }
  DI.caseInsensitiveXPath = caseInsensitiveXPath;
  DI.xpathStabilityAdvice = xpathStabilityAdvice;
  DI.extractXPaths = extractXPaths;
  DI.parseHealInput = parseHealInput;
  DI.renderPOM = renderPOM;
  DI.renderPOMCSV = renderPOMCSV;
  DI.renderPOMXLSX = renderPOMXLSX;
  DI.safeMaintenancePlaywright = safePlaywright;
  DI.initMaintenance = initMaintenance;
})();
