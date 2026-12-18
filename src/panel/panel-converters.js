/* DOM Inspector — Playwright locator language converters (JS → Python/Java/C#). */
(() => {
  "use strict";
  const DI = (globalThis.DIPanel = globalThis.DIPanel || {});

  const readQuoted = (input, start) => {
    const quote = input[start];
    if (!['\"', "'", '`'].includes(quote)) return null;
    let out = "", i = start + 1;
    while (i < input.length) {
      const ch = input[i++];
      if (ch === quote) return { value: out, end: i };
      if (quote === '`' && ch === '$' && input[i] === '{') return null;
      if (ch === '\n' || ch === '\r') return null;
      if (ch !== '\\') { out += ch; continue; }
      if (i >= input.length) return null;
      const next = input[i++];
      if (next === 'u' || next === 'x') {
        let digits;
        if (next === 'u' && input[i] === '{') {
          const end = input.indexOf('}', ++i);
          if (end < 0) return null;
          digits = input.slice(i, end); i = end + 1;
          if (!/^[0-9a-fA-F]{1,6}$/.test(digits) || parseInt(digits, 16) > 0x10ffff) return null;
          out += String.fromCodePoint(parseInt(digits, 16));
        } else {
          const length = next === 'u' ? 4 : 2;
          digits = input.slice(i, i + length); i += length;
          if (!new RegExp(`^[0-9a-fA-F]{${length}}$`).test(digits)) return null;
          out += String.fromCharCode(parseInt(digits, 16));
        }
      } else if (next === '\n') { /* line continuation */ }
      else if (next === '\r') { if (input[i] === '\n') i++; }
      else {
        const map = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', 0: '\0' };
        if (next === '0' && /[0-9]/.test(input[i] || '')) return null;
        if (/[1-9]/.test(next)) return null;
        out += Object.prototype.hasOwnProperty.call(map, next) ? map[next] : next;
      }
    }
    return null;
  };

  const toDoubleQuoted = (code) => {
    let out = "";
    let i = 0;
    while (i < code.length) {
      const ch = code[i];
      if (ch === "'" || ch === '"' || ch === "`") {
        const parsed = readQuoted(code, i);
        if (parsed) {
          out += JSON.stringify(parsed.value);
          i = parsed.end;
          continue;
        }
      }
      out += ch;
      i += 1;
    }
    return out;
  };

  const roleJava = (role) => String(role).replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  const ROLE_CS = {
    rowheader: "RowHeader", columnheader: "ColumnHeader", spinbutton: "SpinButton",
    searchbox: "SearchBox", listitem: "ListItem", progressbar: "ProgressBar",
    contentinfo: "ContentInfo", listbox: "ListBox", combobox: "ComboBox",
    textbox: "TextBox", rowgroup: "RowGroup", menuitem: "Menuitem", menuitemcheckbox: "Menuitemcheckbox", menuitemradio: "Menuitemradio"
  };
  const roleCSharp = (role) => {
    const key = String(role).toLowerCase();
    if (ROLE_CS[key]) return ROLE_CS[key];
    return key.split(/[^a-z0-9]+/).filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("");
  };

  const regexRole = (entry, lang) => {
    // A JS regex literal escapes its delimiter, but the target string does not
    // need that escape. Quote the remaining backslashes for the target language.
    const pattern = JSON.stringify(entry.pattern.replace(/\\\//g, "/"));
    const insensitive = entry.flags.includes("i");
    if (lang === "python") {
      return `.get_by_role("${entry.role}", name=re.compile(${pattern}${insensitive ? ", re.I" : ""}))`;
    }
    if (lang === "java") {
      return `.getByRole(AriaRole.${roleJava(entry.role)}, new Page.GetByRoleOptions().setName(Pattern.compile(${pattern}${insensitive ? ", Pattern.CASE_INSENSITIVE" : ""})))`;
    }
    if (lang === "csharp") {
      return `.GetByRole(AriaRole.${roleCSharp(entry.role)}, new() { Name = new Regex(${pattern}${insensitive ? ", RegexOptions.IgnoreCase" : ""}) })`;
    }
    return `.getByRole("${entry.role}", { name: /${entry.pattern}/i })`;
  };

  // Reject syntax whose meaning the language-specific rewrites do not preserve.
  const supported = (raw, lang) => {
    let normalized = '';
    for (let i = 0; i < raw.length;) {
      if (['"', "'", '`'].includes(raw[i])) {
        const parsed = readQuoted(raw, i);
        if (!parsed || /[\x00-\x1f\x7f]/.test(parsed.value)) return false;
        normalized += JSON.stringify(parsed.value); i = parsed.end;
      } else normalized += raw[i++];
    }
    const string = '"(?:\\\\.|[^"\\\\])*"';
    const regex = '/(?:\\\\.|[^/\\\\\r\n])+/i?';
    const options = `\\{\\s*(?:name:\\s*(?:${string}|${regex})(?:\\s*,\\s*exact:\\s*(?:true|false))?|exact:\\s*(?:true|false))\\s*\\}`;
    const call = new RegExp(`^\\s*\\.\\s*(locator|frameLocator|getByRole|getByText|getByLabel|getByPlaceholder|getByAltText|getByTitle|getByTestId|nth)\\s*\\(\\s*(${string}|\\d+)\\s*(?:,\\s*(${options}))?\\s*\\)`);
    if (!/^page\b/.test(normalized)) return false;
    let rest = normalized.slice(4), frame = false, count = 0;
    while (rest.trim()) {
      const match = rest.match(call);
      if (!match) return false;
      const method = match[1], arg = match[2], opt = match[3];
      if (method === 'nth' ? !/^\d+$/.test(arg) : arg[0] !== '"') return false;
      if (opt && (!['getByRole', 'getByText', 'getByLabel', 'getByPlaceholder', 'getByAltText', 'getByTitle'].includes(method) || (method === 'getByRole' ? !/^\{\s*name:/.test(opt) : !/^\{\s*exact:/.test(opt)))) return false;
      if (opt && /name:\s*\//.test(opt) && /,\s*exact:/.test(opt)) return false;
      if (lang === 'java' && (frame || count > 0) && opt) return false;
      if (method === 'getByRole') {
        const roles = new Set(['alert', 'alertdialog', 'application', 'article', 'banner', 'blockquote', 'button', 'caption', 'cell', 'checkbox', 'code', 'columnheader', 'combobox', 'complementary', 'contentinfo', 'definition', 'deletion', 'dialog', 'directory', 'document', 'emphasis', 'feed', 'figure', 'form', 'generic', 'grid', 'gridcell', 'group', 'heading', 'img', 'insertion', 'link', 'list', 'listbox', 'listitem', 'log', 'main', 'marquee', 'math', 'meter', 'navigation', 'none', 'note', 'option', 'paragraph', 'presentation', 'progressbar', 'radio', 'radiogroup', 'region', 'row', 'rowgroup', 'rowheader', 'scrollbar', 'search', 'searchbox', 'separator', 'slider', 'spinbutton', 'status', 'strong', 'subscript', 'superscript', 'switch', 'tab', 'table', 'tablist', 'tabpanel', 'term', 'textbox', 'time', 'timer', 'toolbar', 'tooltip', 'tree', 'treegrid', 'treeitem']);
        let value; try { value = JSON.parse(arg); } catch (_) { return false; }
        if (!roles.has(value)) return false;
      }
      if (method === 'frameLocator') frame = true;
      rest = rest.slice(match[0].length); count++;
    }
    return count > 0;
  };

  const convertPlaywright = (code, lang, awaitPrefix) => {
    const raw = String(code || "");
    if (lang === "js") return awaitPrefix ? "await " + raw : raw;
    if (!["python", "java", "csharp"].includes(lang) || !supported(raw, lang)) return "Unsupported locator for " + lang + " conversion";

    // The accepted grammar permits whitespace between tokens. Preserve it in
    // literals while normalizing the syntax consumed by the rewrites below.
    let source = "";
    for (let i = 0; i < raw.length;) {
      const parsed = readQuoted(raw, i);
      if (parsed) { source += raw.slice(i, parsed.end); i = parsed.end; continue; }
      if (raw[i] === "/" && source.endsWith(":")) {
        const start = i++;
        while (i < raw.length) {
          if (raw[i] === "\\") { i += 2; continue; }
          if (raw[i++] === "/") break;
        }
        if (raw[i] === "i") i++;
        source += raw.slice(start, i); continue;
      }
      if (raw[i] === ',') source += ', ';
      else if (!/\s/.test(raw[i])) source += raw[i];
      i++;
    }

    // Shield syntax inside quoted values before applying any code rewrites.
    // Pick markers absent from the input so literal marker text survives too.
    let marker = "__DI_QUOTED_SYNTAX__";
    while (source.includes(marker)) marker += "_";
    const protectedChars = { ".": marker + "D", "{": marker + "L", "}": marker + "R" };
    let protectedRaw = "";
    for (let i = 0; i < source.length;) {
      const parsed = readQuoted(source, i);
      if (parsed) {
        const quoted = JSON.stringify(parsed.value);
        protectedRaw += quoted.replace(/[.{}]/g, (ch) => protectedChars[ch]);
        i = parsed.end;
      } else {
        protectedRaw += source[i++];
      }
    }

    const regexRoles = [];
    const work = protectedRaw.replace(
      /\.getByRole\(\s*['"]([^'"]+)['"]\s*,\s*\{\s*name:\s*\/((?:\\.|[^/\\])*)\/([a-z]*)\s*\}\s*\)/g,
      (_match, role, pattern, flags) => {
        regexRoles.push({ role, pattern: pattern.replace(/[.{}]/g, (ch) => protectedChars[ch]), flags });
        return `.${marker}RR${regexRoles.length - 1}__()`;
      }
    );

    let out = toDoubleQuoted(work);
    for (let i = 0; i < regexRoles.length; i += 1) {
      out = out.split(`.${marker}RR${i}__()`).join(regexRole(regexRoles[i], lang));
    }

    if (lang === "python") {
      out = out
        .replace(/\.getByRole\(/g, ".get_by_role(")
        .replace(/\.getByText\(/g, ".get_by_text(")
        .replace(/\.getByLabel\(/g, ".get_by_label(")
        .replace(/\.getByPlaceholder\(/g, ".get_by_placeholder(")
        .replace(/\.getByAltText\(/g, ".get_by_alt_text(")
        .replace(/\.getByTitle\(/g, ".get_by_title(")
        .replace(/\.getByTestId\(/g, ".get_by_test_id(")
        .replace(/\.frameLocator\(/g, ".frame_locator(")
        .replace(/\{\s*name:\s*("(?:[^"\\]|\\.)*")(?:\s*,\s*exact:\s*(true|false))?\s*\}/g,
          (_m, name, exact) => `name=${name}` + (exact ? `, exact=${exact === "true" ? "True" : "False"}` : ""))
        .replace(/\{\s*exact:\s*(true|false)\s*\}/g, (_m, exact) => `exact=${exact === "true" ? "True" : "False"}`);
    } else if (lang === "java") {
      out = out
        .replace(/\.getByRole\(\s*"([^"]+)"\s*,\s*\{\s*name:\s*("(?:[^"\\]|\\.)*")(?:\s*,\s*exact:\s*(true|false))?\s*\}\s*\)/g,
          (_m, role, name, exact) =>
            `.getByRole(AriaRole.${roleJava(role)}, new Page.GetByRoleOptions().setName(${name})${exact ? `.setExact(${exact})` : ""})`)
        .replace(/\.getByRole\(\s*"([^"]+)"\s*\)/g,
          (_m, role) => `.getByRole(AriaRole.${roleJava(role)})`)
        .replace(/\.(getByText|getByLabel|getByPlaceholder|getByAltText|getByTitle)\(\s*("(?:[^"\\]|\\.)*")\s*,\s*\{\s*exact:\s*(true|false)\s*\}\s*\)/g,
          (_m, method, value, exact) => {
            const options = method.charAt(0).toUpperCase() + method.slice(1) + "Options";
            return `.${method}(${value}, new Page.${options}().setExact(${exact}))`;
          });
    } else if (lang === "csharp") {
      const cap = (method) => method.charAt(0).toUpperCase() + method.slice(1);
      out = out
        .replace(/\.getByRole\(\s*"([^"]+)"\s*,\s*\{\s*name:\s*("(?:[^"\\]|\\.)*")(?:\s*,\s*exact:\s*(true|false))?\s*\}\s*\)/g,
          (_m, role, name, exact) =>
            `.GetByRole(AriaRole.${roleCSharp(role)}, new() { Name = ${name}${exact ? `, Exact = ${exact}` : ""} })`)
        .replace(/\.getByRole\(\s*"([^"]+)"\s*\)/g,
          (_m, role) => `.GetByRole(AriaRole.${roleCSharp(role)})`)
        .replace(/\.(getByText|getByLabel|getByPlaceholder|getByAltText|getByTitle)\(\s*("(?:[^"\\]|\\.)*")\s*,\s*\{\s*exact:\s*(true|false)\s*\}\s*\)/g,
          (_m, method, value, exact) => `.${cap(method)}(${value}, new() { Exact = ${exact} })`)
        .replace(/\.(getByText|getByLabel|getByPlaceholder|getByAltText|getByTitle|getByTestId)\(/g,
          (_m, method) => `.${cap(method)}(`)
        .replace(/\.frameLocator\(/g, ".FrameLocator(")
        .replace(/\.locator\(/g, ".Locator(")
        .replace(/\.nth\(/g, ".Nth(")
        .replace(/^page\./, "Page.");
    }

    return out.split(protectedChars["."]).join(".")
      .split(protectedChars["{"]).join("{")
      .split(protectedChars["}"]).join("}");
  };

  DI.convertPlaywright = convertPlaywright;
  DI.toDoubleQuoted = toDoubleQuoted;
})();
