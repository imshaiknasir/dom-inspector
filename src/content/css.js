/* DOM Inspector — CSS selector generation with ranked, verified candidates. */
(() => {
  const DI = (globalThis.DI = globalThis.DI || {});
  const { cssEscape, rawAttr, rootOf, tagOf, isSvg } = DI.util;

  const cssTag = (el) => isSvg(el) ? cssEscape(el.localName) : tagOf(el);

  const ATTR_PRIORITY = [
    ["data-testid", 2],
    ["data-test-id", 3],
    ["data-test", 3],
    ["data-cy", 3],
    ["name", 12],
    ["aria-label", 14],
    ["placeholder", 18],
    ["alt", 22],
    ["title", 24],
    ["role", 28],
    ["type", 30]
  ];

  const looksGenerated = (value) => {
    const v = String(value).trim();
    if (!v || v.length > 48) return true;
    if (/^\d+$/.test(v)) return true;
    if (/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(v)) return true;
    if (/^[a-f0-9]{12,}$/i.test(v) && /\d/.test(v)) return true;
    if (/^(css|sc|jsx|emotion)-?[a-z0-9]{5,}$/i.test(v)) return true;
    if (/(^|[-_])[a-z0-9]{6,}$/i.test(v) && /\d/.test(v) && /[a-z]/i.test(v)) return true;
    return false;
  };

  const attrValue = (value) => DI.util.cssAttr(value);

  // Automatic ancestor discovery must not depend on fields that commonly
  // contain personal information, credentials, or opaque identifiers.
  const safeAncestorData = (name, value) => {
    if (!/^data-[a-z0-9_-]+$/.test(name) ||
        /token|password|passwd|secret|credential|session|auth|api[-_]?key|email|phone|mobile|address|user|customer|person|name|birth|ssn|social[-_]?security|credit|card|account|ip[-_]?address/i.test(name)) return false;
    if (looksGenerated(value) || /@|:\/\/|\s|[+/=]/.test(value) ||
        /token|password|passwd|secret|credential|session|bearer/i.test(value)) return false;
    // Restrict implicit anchors to short, word-like labels without digits;
    // custom attributes can still be explicitly configured by the user.
    return /^[a-z][a-z_-]{0,31}$/i.test(value);
  };

  const classList = (el) => String(el.getAttribute("class") || "")
    .split(/\s+/)
    .map((c) => c.trim())
    .filter((c) => c && !looksGenerated(c));

  const nthSegment = (el) => {
    const tag = cssTag(el);
    const parent = el.parentElement;
    if (!parent) return tag;
    const sameTag = Array.from(parent.children).filter((c) => c.tagName === el.tagName);
    if (sameTag.length <= 1) return tag;
    return `${tag}:nth-of-type(${sameTag.indexOf(el) + 1})`;
  };

  const stabilityFor = (strategy) => {
    if (strategy === "id") return 95;
    if (strategy === "id+tag") return 90;
    if (strategy.startsWith("attr:data-test")) return 100;
    if (strategy.startsWith("attr:")) return 80;
    if (strategy === "ancestor-data") return 72;
    if (strategy === "parent-id") return 75;
    if (strategy === "class") return 62;
    if (strategy === "tag+class" || strategy === "classes") return 58;
    if (strategy === "path") return 38;
    if (strategy === "absolute") return 18;
    return 50;
  };

  const pushCandidate = (list, seen, selector, strategy, score, el) => {
    if (!selector || seen.has(selector)) return;
    seen.add(selector);
    const scope = rootOf(el);
    let matches;
    try { matches = scope.querySelectorAll(selector); } catch (_) { return; }
    if (!Array.prototype.includes.call(matches, el)) return;
    list.push({ selector, count: matches.length, selectsTarget: true, strategy, score, stability: stabilityFor(strategy) });
  };

  const ancestorPath = (el, maxDepth = 7, options = {}) => {
    const parts = [];
    let node = el;
    for (let depth = 0; node && depth < maxDepth; depth += 1) {
      parts.unshift(nthSegment(node));
      const id = options.noAttributes || DI.util.attributePreferences().excluded.has("id") ? "" : rawAttr(node, "id");
      if (id && !looksGenerated(id)) {
        parts[0] = `${cssTag(node)}#${cssEscape(id)}`;
        break;
      }
      if (tagOf(node) === "body") break;
      node = node.parentElement;
    }
    return parts.join(" > ");
  };

  const absolutePath = (el) => {
    const parts = [];
    let node = el;
    while (node && node.nodeType === 1) {
      const tag = cssTag(node);
      const parent = node.parentElement;
      if (!parent) {
        parts.unshift(tag);
        break;
      }
      const same = Array.from(parent.children).filter((c) => c.tagName === node.tagName);
      parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(node) + 1})` : tag);
      node = parent;
    }
    return parts.join(" > ");
  };

  const candidates = (el, options = {}) => {
    const list = [];
    const seen = new Set();
    const tag = cssTag(el);
    const prefs = DI.util.attributePreferences();
    const id = options.noAttributes || prefs.excluded.has("id") ? "" : rawAttr(el, "id");

    if (id && !looksGenerated(id)) {
      pushCandidate(list, seen, `#${cssEscape(id)}`, "id", 1, el);
      pushCandidate(list, seen, `${tag}#${cssEscape(id)}`, "id+tag", 4, el);
    }

    const priorities = [[prefs.testId, 2], ...prefs.custom.map((name) => [name, 5]), ...ATTR_PRIORITY];
    const usedAttrs = new Set();
    for (const [name, score] of priorities) {
      if (options.noAttributes || prefs.excluded.has(name) || usedAttrs.has(name)) continue;
      usedAttrs.add(name);
      // Match XPath's protection against exposing editable input values.
      if (name === "value" && tagOf(el) === "input" && !["submit", "reset", "button"].includes(el.type)) continue;
      const value = rawAttr(el, name);
      if (!value || looksGenerated(value)) continue;
      pushCandidate(list, seen, `${tag}[${name}="${attrValue(value)}"]`, `attr:${name}`, score, el);
      if (name.startsWith("data-test") || name === "data-cy") {
        pushCandidate(list, seen, `[${name}="${attrValue(value)}"]`, `attr:${name}`, score + 1, el);
      }
    }

    const classes = options.noAttributes || prefs.excluded.has("class") ? [] : classList(el);
    for (const cls of classes.slice(0, 4)) {
      pushCandidate(list, seen, `.${cssEscape(cls)}`, "class", 32, el);
      pushCandidate(list, seen, `${tag}.${cssEscape(cls)}`, "tag+class", 34, el);
    }
    if (classes.length > 1) {
      const combo = classes.map((c) => `.${cssEscape(c)}`).join("");
      pushCandidate(list, seen, `${tag}${combo}`, "classes", 36, el);
    }

    // Anchor repeated controls to a stable, unique data attribute on an
    // ancestor. Limit traversal and avoid attributes likely to contain secrets.
    if (!options.noAttributes) {
      const parts = [nthSegment(el)];
      let node = el.parentElement;
      for (let depth = 0; node && depth < 6; depth += 1, node = node.parentElement) {
        for (const attribute of Array.from(node.attributes).slice(0, 30)) {
          const name = attribute.name.toLowerCase();
          const value = attribute.value;
          if (prefs.excluded.has(name) || !safeAncestorData(name, value)) continue;
          const anchor = `[${name}="${attrValue(value)}"]`;
          try {
            const matches = rootOf(el).querySelectorAll(anchor);
            if (matches.length !== 1 || matches[0] !== node) continue;
          } catch (_) { continue; }
          pushCandidate(list, seen, `${anchor} > ${parts.join(" > ")}`, "ancestor-data", 25, el);
        }
        parts.unshift(nthSegment(node));
      }
    }

    const parent = el.parentElement;
    if (parent) {
      const parentId = options.noAttributes || prefs.excluded.has("id") ? "" : rawAttr(parent, "id");
      if (parentId && !looksGenerated(parentId)) {
        pushCandidate(list, seen, `#${cssEscape(parentId)} > ${nthSegment(el)}`, "parent-id", 44, el);
      }
    }

    pushCandidate(list, seen, ancestorPath(el, 7, options), "path", 60, el);
    pushCandidate(list, seen, absolutePath(el), "absolute", 80, el);

    return list.sort((a, b) => a.score - b.score || a.count - b.count || a.selector.length - b.selector.length);
  };

  const best = (el, options = {}) => {
    const all = candidates(el, options);
    return all.find((c) => c.count === 1 && c.selectsTarget) || all.find((c) => c.selectsTarget) || null;
  };

  DI.css = {
    looksGenerated,
    candidates,
    best,
    absolutePath,
    ancestorPath,
    /** CSS chain for each open shadow host, outermost last. */
    shadowChain(el) {
      return DI.util.shadowHosts(el).map((host) => {
        const c = best(host);
        return c ? c.selector : null;
      }).filter(Boolean);
    }
  };
})();
