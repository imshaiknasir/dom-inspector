/* DOM Inspector — shared DOM utilities (content script, isolated world). */
(() => {
  const DI = (globalThis.DI = globalThis.DI || {});

  const cssEscape = (value) => {
    const s = String(value);
    if (globalThis.CSS && typeof CSS.escape === "function") return CSS.escape(s);
    return Array.from(s, (ch, i) => {
      const code = ch.codePointAt(0);
      if (code === 0) return "\ufffd";
      if ((code >= 1 && code <= 31) || code === 127 ||
          (i === 0 && code >= 48 && code <= 57) ||
          (i === 1 && code >= 48 && code <= 57 && s[0] === "-")) return `\\${code.toString(16)} `;
      if (i === 0 && ch === "-" && s.length === 1) return "\\-";
      if (code >= 128 || /[a-zA-Z0-9_-]/.test(ch)) return ch;
      return "\\" + ch;
    }).join("");
  };

  const xpathLiteral = (value) => {
    const s = String(value);
    if (!s.includes("'")) return `'${s}'`;
    if (!s.includes('"')) return `"${s}"`;
    return "concat(" + s.split('"').map((part, i, arr) =>
      `"${part}"` + (i < arr.length - 1 ? `,'"',` : "")
    ).join("") + ")";
  };

  const unescapeString = (value) => String(value == null ? "" : value)
    .replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|[\\'"`bfnrtv0])/g, (match, code) => {
      if (code === "n") return "\n";
      if (code === "r") return "\r";
      if (code === "t") return "\t";
      if (code === "b") return "\b";
      if (code === "f") return "\f";
      if (code === "v") return "\v";
      if (code === "0") return "\0";
      if (code[0] === "x") return String.fromCharCode(parseInt(code.slice(1), 16));
      if (code[0] === "u") return String.fromCharCode(parseInt(code.slice(1), 16));
      return code;
    });

  /* Quote/escape an attribute value for a CSS attribute selector string. */
  const cssAttr = (value) => String(value)
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r/g, "\\d ")
    .replace(/\n/g, "\\a ")
    .replace(/\f/g, "\\c ");

  const normalizeText = (value) => String(value == null ? "" : value).replace(/\s+/g, " ").trim();

  const directText = (el) => {
    let out = "";
    for (const node of el.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) out += node.textContent;
    }
    return normalizeText(out);
  };

  const attr = (el, name) => {
    const v = el.getAttribute && el.getAttribute(name);
    return v == null ? "" : String(v).trim();
  };

  /* Attribute value exactly as declared (no trimming). */
  const rawAttr = (el, name) => {
    const v = el.getAttribute && el.getAttribute(name);
    return v == null ? "" : String(v);
  };

  // Restrict configurable names to simple HTML attribute names so selectors remain valid.
  const attributePreferences = () => {
    const prefs = DI.preferences || {};
    const valid = (name) => typeof name === "string" && /^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(name);
    const excluded = new Set((Array.isArray(prefs.excluded) ? prefs.excluded : []).filter(valid).map((name) => name.toLowerCase()));
    const custom = (Array.isArray(prefs.custom) ? prefs.custom : []).filter(valid).map((name) => name.toLowerCase());
    const testId = valid(prefs.testId) ? prefs.testId.toLowerCase() : "data-testid";
    return { excluded, custom, testId };
  };

  const isSvg = (el) => el.namespaceURI === "http://www.w3.org/2000/svg";
  const isSvgChild = (el) => {
    let node = el;
    for (let i = 0; i < 8 && node; i += 1) {
      if (isSvg(node)) return true;
      node = node.parentElement;
    }
    return false;
  };

  const rootOf = (el) => {
    const root = el.getRootNode ? el.getRootNode() : document;
    return root && root.querySelectorAll ? root : document;
  };

  const countIn = (el, selector) => {
    try {
      return rootOf(el).querySelectorAll(selector).length;
    } catch (_) {
      return 0;
    }
  };

  const deepQueryAll = (selector, root = document) => {
    const out = [];
    try {
      out.push(...root.querySelectorAll(selector));
    } catch (_) {
      return out;
    }
    for (const node of root.querySelectorAll("*")) {
      if (node.shadowRoot) out.push(...deepQueryAll(selector, node.shadowRoot));
    }
    return out;
  };

  // CSS queried from an element must not use ancestors outside that element.
  // Prefix each top-level selector group and reject functional pseudos whose
  // inner selectors could otherwise escape the scope via :is(), :not(), etc.
  const scopedCss = (selector, root = document) => {
    if (root.nodeType !== 1) {
      root.querySelectorAll(selector); // Preserve syntax errors for callers.
      return deepQueryAll(selector, root);
    }
    const source = String(selector);
    const groups = [];
    let part = "", quote = "", bracket = 0;
    for (let i = 0; i < source.length; i++) {
      const ch = source[i];
      if (ch === "\\") { part += ch + (source[++i] || ""); continue; }
      if (quote) { part += ch; if (ch === quote) quote = ""; continue; }
      if (ch === "'" || ch === '"') { quote = ch; part += ch; continue; }
      if (ch === "/" && source[i + 1] === "*") throw new Error("CSS comments are not supported in scoped selectors");
      if (ch === "[") bracket++;
      if (ch === "]") bracket--;
      if (!bracket && ch === "(") {
        // Numeric nth selectors are safe and are emitted by the generators.
        const prefix = part.match(/:nth-(?:last-)?(?:child|of-type)$/i);
        const suffix = source.slice(i).match(/^\(\s*(?:odd|even|[+-]?\d*n(?:\s*[+-]\s*\d+)?|[+-]?\d+)\s*\)/i);
        if (!prefix || !suffix) throw new Error("Unsupported functional pseudo-class in scoped selector");
        part += suffix[0]; i += suffix[0].length - 1; continue;
      }
      if (!bracket && ch === ",") { groups.push(part.trim()); part = ""; continue; }
      part += ch;
    }
    groups.push(part.trim());
    if (groups.some(group => !group)) throw new Error("Invalid scoped selector");
    const scoped = groups.map(group => /^:scope(?![\w-])/i.test(group) ? group : `:scope ${group}`).join(", ");
    const out = Array.from(root.querySelectorAll(scoped));
    if (groups.some(group => /^:scope$/i.test(group))) out.unshift(root);
    for (const node of root.querySelectorAll("*")) {
      if (node.shadowRoot) out.push(...deepQueryAll(selector, node.shadowRoot));
    }
    return out;
  };

  const deepEveryElement = (root = document, out = []) => {
    for (const node of root.querySelectorAll("*")) {
      out.push(node);
      if (node.shadowRoot) deepEveryElement(node.shadowRoot, out);
    }
    return out;
  };

  const NON_CONTENT = /^(script|style|noscript|template|head|title|meta|link|base)$/i;

  /* Deep element list without non-rendered containers (text/role scans). */
  const deepContentElements = (root = document, out = []) => {
    for (const node of root.querySelectorAll("*")) {
      if (NON_CONTENT.test(node.tagName)) continue;
      out.push(node);
      if (node.shadowRoot) deepContentElements(node.shadowRoot, out);
    }
    return out;
  };

  const isInShadow = (el) => {
    const root = el.getRootNode ? el.getRootNode() : null;
    return !!(root && root.host);
  };

  const shadowHosts = (el) => {
    const hosts = [];
    let node = el;
    while (node) {
      const root = node.getRootNode ? node.getRootNode() : null;
      if (root && root.host) {
        hosts.push(root.host);
        node = root.host;
      } else {
        node = null;
      }
    }
    return hosts;
  };

  const iframeChain = (win = window) => {
    const frames = [];
    let current = win;
    while (current && current !== current.top) {
      let frame = null;
      try {
        frame = current.frameElement;
      } catch (_) {
        break;
      }
      if (!frame) break;
      frames.push(frame);
      current = frame.ownerDocument.defaultView;
    }
    return frames.reverse();
  };

  /* Mirrors Playwright's CSS `:visible`: a non-empty box that is not
     display:none or visibility:hidden/collapse (opacity is ignored). */
  const isVisible = (el) => {
    const style = el.ownerDocument.defaultView.getComputedStyle(el);
    if (style.display === "none") return false;
    if (style.visibility === "hidden" || style.visibility === "collapse") return false;
    for (const rect of el.getClientRects()) {
      if (rect.width > 0 && rect.height > 0) return true;
    }
    return false;
  };

  const tagOf = (el) => (el.tagName || "").toLowerCase();

  DI.util = {
    cssEscape,
    cssAttr,
    unescapeString,
    xpathLiteral,
    normalizeText,
    directText,
    attr,
    rawAttr,
    attributePreferences,
    isSvg,
    isSvgChild,
    rootOf,
    countIn,
    deepQueryAll,
    scopedCss,
    deepEveryElement,
    deepContentElements,
    isInShadow,
    shadowHosts,
    iframeChain,
    isVisible,
    tagOf
  };
})();
