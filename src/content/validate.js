/* DOM Inspector — locator detection, validation, match resolution and highlighting. */
(() => {
  const DI = (globalThis.DI = globalThis.DI || {});
  const U = DI.util;


  /* Strip quoted text so path/axis characters inside values stay CSS. */
  const unquoted = (value) => {
    let out = "";
    let quote = null;
    for (let i = 0; i < value.length; i += 1) {
      const ch = value[i];
      if (quote) {
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === "'" || ch === '"') { quote = ch; continue; }
      if (ch === "\\") { out += ch; i += 1; continue; }
      out += ch;
    }
    return out;
  };

  const AXIS = /(?:^|[/(|\s])(ancestor|ancestor-or-self|attribute|child|descendant|descendant-or-self|following|following-sibling|namespace|parent|preceding|preceding-sibling|self)::/;

  const detectType = (value) => {
    // Pasted snippets often start with `await page.…`; ignore the wrapper.
    const v = String(value || "").trim().replace(/^await\s+/, "");
    if (!v) return "css";
    if (v.startsWith("page.") || v.startsWith("getBy") || v.startsWith("locator(")) return "playwright";
    if (v.startsWith("/") || v.startsWith("(/") || v.startsWith("./") || v.startsWith("(")) return "xpath";
    if (/^id\(\s*['"]/.test(v)) return "xpath";
    // A bare relative path (`html/body/div`) or an explicit axis
    // (`following-sibling::button`) is XPath even without a leading slash.
    const plain = unquoted(v);
    if (plain.includes("/") || AXIS.test(plain)) return "xpath";
    return "css";
  };

  // Button-like inputs contribute their displayed value to Playwright's text
  // engine. Never read the value of editable fields.
  const textForLocator = node => {
    if (node.nodeType === 3) return node.nodeValue || "";
    if (node.nodeType !== 1 && node.nodeType !== 11) return "";
    if (node.nodeType === 1) {
      const tag = U.tagOf(node);
      if (["script", "style", "noscript", "head"].includes(tag)) return "";
      if (tag === "input" && ["button", "submit", "reset"].includes(node.type)) return node.value;
    }
    let text = "";
    for (const child of node.childNodes) text += textForLocator(child);
    if (node.shadowRoot) text += textForLocator(node.shadowRoot);
    return text;
  };

  const regexTextMatches = (el, regex) => {
    const matches = node => { regex.lastIndex = 0; return regex.test(U.normalizeText(textForLocator(node))); };
    return matches(el) && !Array.from(el.children).some(matches);
  };

  const textMatches = (el, value, exact) => {
    const own = U.normalizeText(textForLocator(el));
    if (!own) return false;
    const normalized = U.normalizeText(value);
    const wanted = exact ? normalized : normalized.toLowerCase();
    const has = exact ? own === wanted : own.toLowerCase().includes(wanted);
    if (!has) return false;
    for (const child of el.children) {
      const t = U.normalizeText(textForLocator(child));
      if (!t) continue;
      const childHas = exact ? t === wanted : t.toLowerCase().includes(wanted);
      if (childHas) return false;
    }
    return true;
  };

  // Playwright gives aria-labelledby precedence over aria-label, then native
  // labels. Match each target's effective label instead of unioning sources.
  const labelTargetsMatching = (test, doc = document) => {
    const out = [];
    for (const el of U.deepContentElements(doc, [])) {
      const root = el.getRootNode();
      const ids = U.attr(el, "aria-labelledby");
      const references = ids ? ids.split(/\s+/).map(id => root.getElementById?.(id)).filter(Boolean) : [];
      let labels;
      if (references.length) labels = [U.normalizeText(references.map(node => node.textContent).join(" "))];
      else if (U.attr(el, "aria-label")) labels = [U.normalizeText(U.attr(el, "aria-label"))];
      else labels = Array.from(el.labels || [], label => U.normalizeText(label.textContent));
      if (labels.some(test)) out.push(el);
    }
    return out;
  };

  const labelTargets = (value, exact, doc = document) => {
    const wanted = U.normalizeText(value);
    return labelTargetsMatching(text => exact ? text === wanted : text.toLowerCase().includes(wanted.toLowerCase()), doc);
  };

  const labelTargetsRegex = (regex, doc = document) => labelTargetsMatching(text => {
    regex.lastIndex = 0;
    return regex.test(text);
  }, doc);

  const hasFramePrefix = (expr) => /^(?:await\s+)?page\s*\.frameLocator\s*\(/.test(expr);

  // Skip entire literals before recognizing method boundaries. A filter value may
  // itself contain quotes, braces, commas or text that looks like another call.
  const literalAtStart = source => {
    const literal = /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|\x60(?:\\.|[^\x60\\])*\x60|\/(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\[])+\/[gimsuy]*/y;
    const token = literal.exec(source);
    if (!token) throw new Error("Expected a quoted string or supported regular expression");
    return token[0];
  };

  // Parse the entire literal subset before querying. Only a dot following a
  // completed call introduces another method. No page or user code is run.
  const parseChain = (source, allowWithin = false) => {
    let rest = source.trim().replace(/^(?:await\s+)?page\s*\.\s*/, "");
    const invalid = () => { throw new Error("Invalid or unsupported Playwright locator"); };
    const take = pattern => {
      const match = pattern.exec(rest);
      if (match) rest = rest.slice(match[0].length).trimStart();
      return match?.[0];
    };
    const literal = () => {
      const raw = literalAtStart(rest);
      rest = rest.slice(raw.length).trimStart();
      if (raw.startsWith("/")) {
        const spec = DI.playwright.parseTextFilter(raw);
        if (!spec?.regex) throw new Error("Invalid or unsupported regular expression");
        return spec.regex;
      }
      if (raw[0] === "\x60" && /\$\{/.test(raw)) invalid();
      return U.unescapeString(raw.slice(1, -1));
    };
    const optionsFor = (method, depth) => {
      const options = Object.create(null);
      const allowed = method === "filter" || method === "locator" ? ["hasText", "hasNotText", "has", "hasNot", "visible"]
        : method === "getByRole" ? ["name", "level", "includeHidden", "exact", "checked", "selected", "expanded", "disabled", "pressed"]
        : ["exact"];
      if (!take(/^\{/)) invalid();
      while (!rest.startsWith("}")) {
        const key = take(/^\w+/);
        if (!allowed.includes(key) || key in options || !take(/^:/)) invalid();
        if (key === "has" || key === "hasNot") options[key] = operand(depth);
        else if (["name", "hasText", "hasNotText"].includes(key)) options[key] = literal();
        else if (key === "level") options[key] = Number(take(/^[1-9]\d*/) || invalid());
        else options[key] = (take(/^(?:true|false)\b/) || invalid()) === "true";
        if (!take(/^,/)) break;
      }
      if (!take(/^\}/)) invalid();
      return options;
    };
    // A nested page locator is evaluated relative to the candidate for has,
    // and relative to the original root for and/or. Never cross a frame here.
    const operand = depth => {
      if (depth >= 8 || !take(/^page\s*\.\s*/)) invalid();
      return chain(depth + 1);
    };
    const chain = depth => {
      const steps = [];
      let inFrame = false;
      let pendingFrame = false;
      do {
        const method = take(/^(?:frameLocator|contentFrame|locator|getBy(?:Text|Role|TestId|Label|AltText|Title|Placeholder)|first|last|nth|filter|and|or|within)\b/);
        if (!method || !take(/^\(/)) invalid();
        if (steps.some(step => step.method === "within") && ["and", "or", "frameLocator", "contentFrame"].includes(method)) invalid();
        let arg, options = {};
        if (["first", "last", "nth"].includes(method)) {
          if (!steps.length) invalid();
          arg = method === "first" ? 0 : method === "last" ? -1 : Number(take(/^-?\d+/) || invalid());
        } else if (method === "within") {
          if (!allowWithin) throw new Error("Unsupported action locator. Use within() only in the tester.");
          if (!steps.length || depth || inFrame || steps.some(step => ["within", "and", "or"].includes(step.method))) invalid();
          arg = operand(depth);
          if (arg.some(step => ["within", "and", "or"].includes(step.method))) invalid();
        } else if (method === "and" || method === "or") {
          if (!steps.length || inFrame) invalid();
          arg = operand(depth);
        } else if (method === "filter") {
          if (!steps.length || pendingFrame) invalid();
          options = optionsFor(method, depth);
        } else if (method === "contentFrame") {
          if (!steps.length || pendingFrame || depth) invalid();
          pendingFrame = inFrame = true;
        } else {
          pendingFrame = method === "frameLocator";
          if (pendingFrame && depth) invalid();
          if (pendingFrame) inFrame = true;
          arg = literal();
          if (arg instanceof RegExp && ["locator", "frameLocator", "getByRole"].includes(method)) invalid();
          if (take(/^,/)) {
            if (method === "frameLocator" || method === "getByTestId") invalid();
            options = optionsFor(method, depth);
          }
        }
        if (inFrame && (options.has || options.hasNot)) invalid();
        if (!take(/^\)/)) invalid();
        steps.push({ method, arg, options });
      } while (take(/^\./));
      if (pendingFrame) invalid();
      return steps;
    };
    const steps = chain(0);
    if (rest && rest !== ";") invalid();
    return steps;
  };

  const matches = (value, wanted, exact) => {
    if (wanted instanceof RegExp) {
      wanted.lastIndex = 0;
      return wanted.test(value);
    }
    return exact ? value === wanted : U.normalizeText(value).toLowerCase().includes(U.normalizeText(wanted).toLowerCase());
  };

  const findStep = ({ method, arg, options }, doc) => {
    if (method === "locator" || method === "frameLocator") return queryLocator(arg, doc);
    if (method === "getByLabel") {
      // The label can be outside the scope even though its control is inside.
      const tree = doc.getRootNode();
      const targets = arg instanceof RegExp ? labelTargetsRegex(arg, tree) : labelTargets(arg, options.exact, tree);
      return targets.filter(node => {
        // Element.contains does not cross a shadow boundary. Walk the hosts
        // while still excluding for= references to controls outside the scope.
        for (let current = node; current; current = current.getRootNode().host) {
          if (node !== doc && doc.contains(current)) return true;
        }
        return false;
      });
    }
    const all = U.deepContentElements(doc, []);
    // Playwright's text engine can match the scope itself. Role and
    // attribute queries search descendants only.
    if (method === "getByText" && doc.nodeType === 1) all.unshift(doc);
    if (method === "getByText") return all.filter(el => arg instanceof RegExp
      ? regexTextMatches(el, arg) : textMatches(el, arg, options.exact));
    if (method === "getByRole") {
      const name = typeof options.name === "string" ? U.normalizeText(options.name) : options.name;
      return all.filter(el => {
        if (DI.playwright.implicitRole(el) !== arg) return false;
        if (!options.includeHidden && !DI.playwright.roleEligible(el)) return false;
        if (options.level && DI.playwright.roleLevel(el) !== options.level) return false;
        if (!DI.playwright.roleStateMatches(el, options)) return false;
        return name === undefined || matches(U.normalizeText(DI.playwright.accessibleName(el)), name, options.exact);
      });
    }
    const attr = { getByPlaceholder: "placeholder", getByAltText: "alt", getByTitle: "title",
      getByTestId: DI.playwright.testIdAttribute() }[method];
    return all.filter(el => el.hasAttribute(attr) && matches(U.rawAttr(el, attr), arg, method === "getByTestId" || options.exact));
  };

  const resolvePlaywright = (expr, doc = document) => resolveSteps(parseChain(expr), doc, { remaining: 10000 });
  const resolveTesterPlaywright = expr => resolveSteps(parseChain(expr, true), document, { remaining: 10000 });

  const resolveSteps = (steps, doc, budget) => {
    if (--budget.remaining < 0) throw new Error("Too many nested locator evaluations. Narrow the outer locator.");
    let nodes = [doc];
    let framePending = false;
    for (const [index, step] of steps.entries()) {
      const { method, arg, options } = step;
      if (method === "within") {
        const parents = resolveSteps(arg, doc, budget);
        const found = new Set();
        for (const parent of parents) {
          for (const node of resolveSteps(steps.slice(0, index), parent, budget)) found.add(node);
        }
        nodes = [...found];
        if (new Set(nodes.map(node => node.getRootNode())).size > 1) throw new Error("Unsupported within across shadow trees");
        nodes.sort((a, b) => a === b ? 0 : a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
        continue;
      }
      if (["first", "last", "nth"].includes(method)) {
        const node = nodes.at(arg);
        nodes = node ? [node] : [];
        continue;
      }
      if (method === "contentFrame") {
        framePending = true;
        continue;
      }
      if (method === "and" || method === "or") {
        const other = new Set(resolveSteps(arg, doc, budget));
        if (method === "and") nodes = nodes.filter(node => other.has(node));
        else {
          // A union is in DOM order even when its operands are reversed.
          // compareDocumentPosition is implementation-defined across trees.
          const union = [...new Set([...nodes, ...other])];
          const trees = new Set(union.map(node => node.getRootNode()));
          if (trees.size > 1) throw new Error("Unsupported union across shadow trees");
          nodes = union.sort((a, b) => {
            if (a === b) return 0;
            return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
          });
        }
        continue;
      }
      if (framePending) {
        if (nodes.length > 1) throw new Error("Frame locator matched multiple elements");
        if (!nodes.length) return [];
        const frame = nodes[0];
        if (!frame.contentDocument) throw new Error("Cannot inspect a cross-origin frame or unavailable frame document");
        nodes = [frame.contentDocument];
        framePending = false;
      }
      if (method !== "filter") {
        const found = new Set();
        const xpath = method === "locator" && /^(?:xpath=|\/\/|\()/.test(arg);
        for (const root of nodes) {
          const scopes = root.shadowRoot && !xpath ? [root, root.shadowRoot] : [root];
          for (const scope of scopes) {
            for (const node of findStep(step, scope)) found.add(node);
          }
        }
        nodes = [...found];
        framePending = method === "frameLocator";
      }
      for (const key of ["has", "hasNot"]) {
        if (options[key]) nodes = nodes.filter(el =>
          (resolveSteps(options[key], el, budget).length > 0) === (key === "has"));
      }
      for (const key of ["hasText", "hasNotText"]) {
        const value = options[key];
        if (value === undefined) continue;
        const spec = value instanceof RegExp ? { regex: value } : { text: value };
        nodes = nodes.filter(el => DI.playwright.matchesHasText(el, spec) === (key === "hasText"));
      }
      if (options.visible !== undefined) nodes = nodes.filter(el => U.isVisible(el) === options.visible);
    }
    if (framePending) throw new Error("Expected a locator inside the frame");
    return nodes;
  };

  const queryLocator = (arg, doc) => {
    const engine = arg.match(/^(.*?):(has-text|text-is|text)\(\s*(['"])([\s\S]*)\3\s*\)\s*$/);
    if (engine) {
      const tag = (engine[1] || "").trim() || "*";
      const mode = engine[2];
      const value = U.unescapeString(engine[4]);
      return U.deepContentElements(doc, []).filter((el) => {
        if (tag !== "*" && U.tagOf(el) !== tag) return false;
        if (mode === "has-text") {
          const hay = U.normalizeText(el.textContent).toLowerCase();
          return hay.includes(U.normalizeText(value).toLowerCase());
        }
        return textMatches(el, value, mode === "text-is");
      });
    }
    const visibility = arg.match(/^(.*?):(visible|hidden)$/);
    if (visibility) {
      const base = (visibility[1] || "*").trim() || "*";
      const wantVisible = visibility[2] === "visible";
      return U.scopedCss(base, doc).filter((el) => U.isVisible(el) === wantVisible);
    }
    if (arg.startsWith("css=")) {
      return U.scopedCss(arg.slice(4), doc);
    }
    if (arg.startsWith("text=")) {
      const raw = arg.slice(5);
      const spec = DI.playwright.parseTextFilter(raw);
      if (!spec) return [];
      const quoted = /^(['"])[\s\S]*\1$/.test(raw.trim());
      const all = U.deepContentElements(doc, []);
      if (doc.nodeType === 1) all.unshift(doc);
      if (spec.regex) return all.filter((el) => regexTextMatches(el, spec.regex));
      return all.filter((el) => textMatches(el, spec.text, quoted));
    }
    if (arg.startsWith("xpath=") || arg.startsWith("//") || arg.startsWith("(")) {
      const xpath = arg.replace(/^xpath=/, "");
      const owner = doc.ownerDocument || doc;
      const scoped = doc.nodeType === 1 && xpath.startsWith("/") ? "." + xpath : xpath;
      const result = owner.evaluate(scoped, doc, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
      return Array.from({ length: result.snapshotLength }, (_, i) => result.snapshotItem(i))
        .filter(node => node.nodeType === 1);
    }
    return U.scopedCss(arg, doc);
  };

  const frameDocs = (doc = document, seen = new Set()) => {
    const docs = [];
    if (!doc || seen.has(doc)) return docs;
    seen.add(doc);
    for (const frame of U.deepQueryAll("iframe, frame", doc)) {
      let child = null;
      try { child = frame.contentDocument || frame.contentWindow.document; } catch (_) { continue; }
      if (!child || seen.has(child)) continue;
      docs.push(child);
      docs.push(...frameDocs(child, seen));
    }
    return docs;
  };

  const queryAllWithFrames = (selector, aggregate) => {
    const out = U.deepQueryAll(selector);
    if (out.length && !aggregate) return out;
    for (const doc of frameDocs()) out.push(...U.deepQueryAll(selector, doc));
    return out;
  };

  const xpathWithFrames = (xpath, aggregate) => {
    const out = DI.xpath.snapshot(xpath);
    if (out.length && !aggregate) return out;
    for (const doc of frameDocs()) out.push(...DI.xpath.snapshot(xpath, doc));
    return out;
  };

  const resolve = (type, value, aggregate = false) => {
    const v = String(value || "").trim();
    if (!v) return { elements: [], error: "Empty locator" };
    if (type === "playwright") {
      try {
        return { elements: resolveTesterPlaywright(v), error: null };
      } catch (error) {
        return { elements: [], error: error.message };
      }
    }
    if (type === "xpath") {
      try {
        const elements = xpathWithFrames(v, aggregate);
        if (!elements.length) {
          document.evaluate(v, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
        }
        return { elements, error: null };
      } catch (error) {
        return { elements: [], error: error.message };
      }
    }
    try {
      document.querySelectorAll(v);
      return { elements: queryAllWithFrames(v, aggregate), error: null };
    } catch (error) {
      return { elements: [], error: error.message };
    }
  };

  const highlighted = new Map();
  const clearHighlight = () => {
    for (const [el, style] of highlighted) {
      el.style.outline = style.outline;
      el.style.outlineOffset = style.offset;
    }
    highlighted.clear();
  };

  const HIGHLIGHT_LIMIT = 500;

  const highlight = (elements) => {
    clearHighlight();
    let marked = 0;
    for (const el of elements) {
      if (!el || el.nodeType !== 1 || !el.isConnected) continue;
      if (marked >= HIGHLIGHT_LIMIT) break;
      highlighted.set(el, { outline: el.style.outline, offset: el.style.outlineOffset });
      el.style.outline = "2px solid #ff5a1f";
      el.style.outlineOffset = "1px";
      marked += 1;
    }
    if (elements[0] && elements[0].scrollIntoView) {
      try { elements[0].scrollIntoView({ block: "center", inline: "nearest" }); } catch (_) {}
    }
  };

  const test = (type, value, { aggregateFrames = false } = {}) => {
    const actualType = type === "auto" ? detectType(value) : type;
    const { elements, error } = resolve(actualType, value, aggregateFrames);
    // Attribute and text node XPath results are not element locators.
    const nodes = (elements || []).filter((node) => node && node.nodeType === 1);
    return {
      ok: !error && nodes.length > 0,
      type: actualType,
      count: nodes.length,
      error: error || (nodes.length ? null : "No elements matched"),
      elements: nodes
    };
  };

  DI.validate = { detectType, resolve, resolvePlaywright, hasFramePrefix, test, highlight, clearHighlight };
})();
