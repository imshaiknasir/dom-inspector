/* DOM Inspector — element picker and message bridge. */
(() => {
  const DI = (globalThis.DI = globalThis.DI || {});
  const U = DI.util;

  let active = false;
  let sessionId = null;
  let continuous = false;
  let pickMode = "element";
  let reference = null;
  let lastPicked = null;
  let selectionUrl = location.href;
  let contextTarget = null;
  let overlay = null;
  let lastTarget = null;

  const ensureOverlay = () => {
    if (overlay) {
      const parent = document.documentElement || document.body;
      if (overlay.isConnected) return overlay;
      if (parent) {
        parent.appendChild(overlay);
        return overlay;
      }
      return overlay;
    }
    overlay = document.createElement("div");
    overlay.id = "di-picker-overlay";
    overlay.setAttribute("aria-hidden", "true");
    const parent = document.documentElement || document.body;
    if (parent) parent.appendChild(overlay);
    return overlay;
  };

  const targetFromEvent = (event) => {
    const path = typeof event.composedPath === "function" ? event.composedPath() : [];
    const node = path.find((item) => item && item.nodeType === 1);
    return node || event.target;
  };

  const paint = (el) => {
    if (!el || el === overlay) return;
    const rect = el.getBoundingClientRect();
    const node = ensureOverlay();
    node.style.width = `${Math.max(rect.width, 1)}px`;
    node.style.height = `${Math.max(rect.height, 1)}px`;
    node.style.transform = `translate(${rect.left + window.scrollX}px, ${rect.top + window.scrollY}px)`;
    node.dataset.tag = U.tagOf(el);
    lastTarget = el;
  };

  const onMove = (event) => {
    if (!active) return;
    const el = targetFromEvent(event);
    if (!el || el === overlay) return;
    if (overlay) overlay.classList.remove("di-picked");
    paint(el);
  };

  // Native focus changes on press can close a suggestion list and move
  // the target before click. Suppress them only during primary-button picks.
  // Always resolve the actual click rather than replaying a saved target.
  let disabledPress = null;
  const onPress = (event) => {
    if (!active || event.button !== 0 || event.isPrimary === false) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type === "pointerdown") {
      const node = targetFromEvent(event);
      disabledPress = node?.matches?.(":disabled") ? { node, id: event.pointerId } : null;
    }
  };

  // Chromium suppresses click on disabled form controls, including controls
  // disabled by a fieldset. Require a complete press on the same disabled node.
  const onRelease = event => {
    if (!disabledPress || disabledPress.id !== event.pointerId) return;
    const { node } = disabledPress;
    disabledPress = null;
    if (event.type !== "pointerup" || !active || event.button !== 0 ||
        !node.isConnected || targetFromEvent(event) !== node || !node.matches(":disabled")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    pick(node);
  };

  const onClick = (event) => {
    if (!active) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    const el = targetFromEvent(event);
    if (!el || el === overlay) return;
    pick(el);
  };

  const clearContext = () => { contextTarget = null; };
  const onContext = (event) => {
    if (DI.preferences?.hideMenus === true) return clearContext();
    const el = targetFromEvent(event);
    if (el && el.nodeType === 1) contextTarget = el;
  };

  document.addEventListener("contextmenu", onContext, true);

  const finishSession = (reason) => {
    const finished = sessionId;
    stop();
    try {
      const result = chrome.runtime.sendMessage({ type: "DI_PICK_STOP_REQUEST", sessionId: finished, reason });
      if (result && result.catch) result.catch(() => {});
    } catch (_) {}
  };

  const onKey = (event) => {
    if (event.key === "Escape" && active) finishSession("escape");
  };

  // Keep the highlight attached to the hovered element while the page scrolls.
  const onScroll = () => {
    if (!active || !lastTarget || !lastTarget.isConnected) return;
    paint(lastTarget);
  };

  const safe = (fn, fallback) => {
    try {
      return fn();
    } catch (error) {
      return fallback === undefined ? { error: error.message } : fallback;
    }
  };

  // Isolated-world state is shared with the top frame when it is same-origin.
  // The weak reference does not keep a removed selection alive.
  const selectionStore = () => {
    try {
      const topDI = window.top.DI || (window.top.DI = {});
      return topDI;
    } catch (_) {
      return DI;
    }
  };

  const incompleteFramePath = (frames) => {
    try {
      return window !== window.top && (!frames.length || frames[0].ownerDocument.defaultView !== window.top);
    } catch (_) {
      return true;
    }
  };

  const describe = (el) => {
    const pickId = Array.from(crypto.getRandomValues(new Uint32Array(4)),
      (part) => part.toString(16).padStart(8, "0")).join("");
    selectionStore().pickerSelection = { pickId, element: new WeakRef(el) };
    const options = { noAttributes: DI.preferences?.noAttributes === true };
    const css = safe(() => DI.css.candidates(el, options), []);
    const xp = safe(() => DI.xpath.candidates(el, options), []);
    const playwright = safe(() => DI.playwright.generate(el), []);
    const formats = safe(() => DI.formats.formats(el), []);
    const selenium = safe(() => DI.formats.generate(el), []);
    const indexed = safe(() => DI.xpath.indexed(el, options), null);

    const frames = U.iframeChain();
    return {
      pickId,
      testIdAttribute: safe(() => DI.playwright.testIdAttribute(), "data-testid"),
      url: location.href,
      insights: DI.insights?.(el),
      frame: {
        depth: frames.length,
        chain: frames.map((frame) => ({ tag: U.tagOf(frame), id: U.attr(frame, "id"), name: U.attr(frame, "name"), src: U.attr(frame, "src").slice(0, 200) })),
        crossOrigin: incompleteFramePath(frames),
        xpath: safe(() => DI.xpath.frameXPath(), null)
      },
      shadow: {
        inShadow: U.isInShadow(el),
        hosts: U.shadowHosts(el).map((host) => ({ tag: U.tagOf(host), id: U.attr(host, "id") })),
        hostCss: safe(() => DI.css.shadowChain(el), [])
      },
      element: {
        tag: U.tagOf(el),
        id: U.attr(el, "id"),
        classes: U.attr(el, "class"),
        name: U.attr(el, "name"),
        role: safe(() => DI.playwright.implicitRole(el), null),
        accessibleName: safe(() => DI.playwright.accessibleName(el), ""),
        text: U.normalizeText(el.textContent).slice(0, 200),
        visible: U.isVisible(el)
      },
      css: { best: css.find((c) => c.count === 1) || css[0] || null, candidates: css.slice(0, 12) },
      xpath: {
        best: xp.find((c) => c.count === 1) || xp[0] || null,
        candidates: xp.slice(0, 12),
        absolute: safe(() => DI.xpath.absoluteXPath(el), null),
        indexed
      },
      playwright: playwright.slice(0, 16),
      selenium,
      formats,
      axes: reference && reference.isConnected
        ? safe(() => DI.xpath.axes(reference, el), [])
        : [],
      reference: reference && reference.isConnected
        ? { tag: U.tagOf(reference), id: U.attr(reference, "id"), text: U.normalizeText(reference.textContent).slice(0, 80) }
        : null
    };
  };

  const pick = (el) => {
    if (selectionUrl !== location.href) {
      reference = null;
      lastPicked = null;
      selectionUrl = location.href;
    }
    if (pickMode === "reference") {
      reference = el;
      paint(el);
      finishSession("reference");
      try {
        chrome.runtime.sendMessage({
          type: "DI_REFERENCE",
          payload: { tag: U.tagOf(el), id: U.attr(el, "id"), text: U.normalizeText(el.textContent).slice(0, 120) }
        });
      } catch (_) {}
      pickMode = "element";
      return;
    }
    if (!reference && lastPicked && lastPicked.isConnected) reference = lastPicked;
    const payload = describe(el);
    lastPicked = el;
    if (!continuous) finishSession("picked");
    try {
      chrome.runtime.sendMessage({ type: "DI_ELEMENT", payload });
    } catch (_) {}
    paint(el);
    if (!continuous) {
      // Brief confirmation in the picked frame only, with no event listeners.
      const confirmation = overlay;
      confirmation.classList.add("di-picked");
      setTimeout(() => {
        if (!active && overlay === confirmation) stop();
      }, 1500);
    }
  };

  const detach = () => {
    disabledPress = null;
    document.removeEventListener("mousemove", onMove, true);
    document.removeEventListener("pointerdown", onPress, true);
    document.removeEventListener("pointerup", onRelease, true);
    document.removeEventListener("pointercancel", onRelease, true);
    document.removeEventListener("mousedown", onPress, true);
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("scroll", onScroll, true);
  };

  const start = () => {
    // Always detach first so a restarted picker never stacks listeners (for
    // example after a non-continuous pick leaves the Escape handler active).
    detach();
    active = true;
    ensureOverlay().classList.remove("di-picked");
    document.addEventListener("mousemove", onMove, true);
    document.addEventListener("pointerdown", onPress, true);
    document.addEventListener("pointerup", onRelease, true);
    document.addEventListener("pointercancel", onRelease, true);
    document.addEventListener("mousedown", onPress, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("scroll", onScroll, true);
  };

  const stop = () => {
    active = false;
    detach();
    if (overlay) overlay.remove();
    overlay = null;
    lastTarget = null;
  };

  // A scan is explicit and read-only. Only serialize selectors that resolve
  // back to the original node through the entire Playwright frame chain.
  function scanControls(deep) {
    const selector = 'button,input:not([type="hidden"]),textarea,select,a[href],[role="button"],[role="link"],[role="checkbox"],[role="switch"],[role="combobox"],[role="tab"]';
    const entries = [];
    const scopes = [{ doc: document, prefix: "page" }];
    let visited = 0, frames = 0, skippedFrames = 0, truncated = false;
    let remaining = 15000;
    for (const { doc, prefix } of scopes) {
      const controls = [], children = [], ids = new Map();
      // Bound discovery before attempting repeated uniqueness checks. Never
      // infer ID uniqueness or emit partial results for a half-walked document.
      const roots = [doc];
      for (const root of roots) {
        const walker = doc.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
        for (let el = walker.nextNode(); el; el = walker.nextNode()) {
          if (--remaining < 0) return { entries, skipped: visited - entries.length, skippedFrames, budgetExceeded: true };
          if (el.matches(selector)) controls.push(el);
          if (!deep) continue;
          if (el.id) ids.set(el.id, ids.has(el.id) ? null : el);
          if (el.shadowRoot) roots.push(el.shadowRoot);
          if (el.matches("iframe,frame")) children.push(el);
        }
      }
      const simple = el => /^[a-zA-Z_][a-zA-Z_-]{0,63}$/.test(el.id) && ids.get(el.id) === el;
      const call = (method, path) => "." + method + "(" + JSON.stringify(path) + ")";
      const locate = (node, method) => {
        if (simple(node)) return prefix + call(method, "#" + node.id);
        const hosts = U.shadowHosts(node).reverse();
        if (!hosts.length) {
          const path = DI.xpath.absoluteXPath(node);
          return path && prefix + call(method, "xpath=" + path);
        }
        let chain = prefix;
        for (const host of hosts) {
          chain += call("locator", simple(host) ? "#" + host.id : DI.css.absolutePath(host));
        }
        return chain + call(method, DI.css.absolutePath(node));
      };
      for (const node of controls) {
        if (visited >= 100) { truncated = true; break; }
        visited++;
        if (!U.isVisible(node)) continue;
        const code = safe(() => locate(node, "locator"), null);
        if (!code || code.length > 2048) continue;
        const result = DI.validate.test("playwright", code);
        if (result.count !== 1 || result.elements[0] !== node) continue;
        entries.push({ name: (node.id || U.attr(node, "name") || node.localName).slice(0, 80), code });
      }
      if (truncated) break;
      if (!deep) continue;
      for (const frame of children) {
        if (frames >= 20) { skippedFrames++; continue; }
        frames++;
        const child = safe(() => frame.contentDocument, null);
        const chain = child && U.isVisible(frame) && safe(() => locate(frame, "frameLocator"), null);
        if (!chain || chain.length > 2048) { skippedFrames++; continue; }
        scopes.push({ doc: child, prefix: chain });
      }
    }
    return { entries, skipped: visited - entries.length, truncated, ...(deep ? { skippedFrames } : {}) };
  }

  // A delayed highlight must not undo a newer clear from the same panel.
  // Bound state across panel reloads and independent DevTools windows.
  const visualRevisions = new Map();
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.type) return undefined;
    // Validation/repair is answered by the top frame, which also searches
    // same-origin child frames. This prevents a child frame from winning the
    // response race when the panel did not address a specific frame.
    if (message.type === "DI_SCAN_POM") {
      if (window !== window.top) return undefined;
      sendResponse(scanControls(message.includeNested === true));
      return true;
    }
    if ((message.type === "DI_TEST" || message.type === "DI_FIX") &&
        window.top !== window.self && !message.allowFrames) {
      return undefined;
    }
    if ((message.type === "DI_CLEAR" || (message.type === "DI_TEST" && message.highlight)) &&
        message.visualSession && Number.isSafeInteger(message.visualRevision)) {
      const key = message.visualSession;
      if (message.visualRevision <= (visualRevisions.get(key) || 0)) {
        sendResponse({ ok: false, error: "Superseded highlight request" });
        return true;
      }
      visualRevisions.delete(key);
      visualRevisions.set(key, message.visualRevision);
      if (visualRevisions.size > 16) visualRevisions.delete(visualRevisions.keys().next().value);
    }
    if (message.type === "DI_START") {
      sessionId = message.sessionId == null ? null : message.sessionId;
      continuous = !!message.continuous;
      pickMode = message.mode === "reference" ? "reference" : "element";
      start();
      sendResponse({ ok: true, frame: location.href });
      return true;
    }
    if (message.type === "DI_STOP_SESSION") {
      if (active && message.sessionId === sessionId) stop();
      sendResponse({ ok: true });
      return true;
    }
    if (message.type === "DI_STOP") {
      stop();
      sendResponse({ ok: true });
      return true;
    }
    if (message.type === "DI_TEST") {
      const result = DI.validate.test(message.locatorType || "auto", message.value || "", { aggregateFrames: message.aggregateFrames === true });
      // Re-resolve each navigation request. A scroll position is never an action target.
      const navigate = message.highlight && Number.isSafeInteger(message.matchIndex) && result.count > 0;
      const index = navigate ? ((message.matchIndex % result.count) + result.count) % result.count : 0;
      if (message.highlight) DI.validate.highlight(navigate ? [result.elements[index]] : result.elements);
      const response = { ok: result.ok, type: result.type, count: result.count, error: result.error };
      if (message.recommend && result.count === 1) {
        const node = result.elements[0];
        for (const row of safe(() => DI.playwright.generate(node), [])) {
          if (row.count !== 1 || row.selector === message.value) continue;
          const check = DI.validate.test("playwright", row.selector);
          if (check.count === 1 && check.elements[0] === node) {
            response.recommendation = row.selector;
            break;
          }
        }
      }
      if (message.proposalId) {
        response.sameProposal = result.count === 1 && DI.repair.verifies(message.proposalId, result.elements[0]);
      }
      if (navigate) response.matchIndex = index;
      const selected = selectionStore().pickerSelection;
      if (message.pickId && selected && message.pickId === selected.pickId) {
        const element = selected.element.deref();
        if (!element || !element.isConnected) response.selection = "detached";
        else if (result.count) response.selection = result.elements.includes(element) ? "included" : "different";
      }
      if (message.diagnostics && result.count) {
        response.documents = new Set(result.elements.map(node => node.ownerDocument)).size;
        response.inFrame = result.elements[0].ownerDocument !== document;
        if (result.count <= 500) {
          response.visible = result.elements.filter(node => {
            if (!U.isVisible(node)) return false;
            return U.iframeChain(node.ownerDocument.defaultView).every(U.isVisible);
          }).length;
        }
      }
      sendResponse(response);
      return true;
    }
    if (message.type === "DI_CLEAR") {
      DI.validate.clearHighlight();
      sendResponse({ ok: true });
      return true;
    }
    if (message.type === "DI_CLEAR_REFERENCE") {
      reference = null;
      lastPicked = null;
      sendResponse({ ok: true });
      return true;
    }
    if (message.type === "DI_COPY_BEST") {
      const el = !DI.preferences?.hideMenus && contextTarget?.isConnected ? contextTarget : null;
      if (!el) {
        sendResponse({ ok: false, error: "No context element recorded" });
        return true;
      }
      if (incompleteFramePath(U.iframeChain())) {
        sendResponse({ ok: false, error: "Frame path is incomplete" });
        return true;
      }
      const css = safe(() => DI.css.best(el), null);
      const xp = safe(() => DI.xpath.best(el), null);
      const needsContext = U.isInShadow(el) || U.iframeChain().length > 0;
      const pw = needsContext
        ? (safe(() => DI.playwright.generate(el), []) || []).find((item) => item.count === 1)
        : null;
      // A frame/shadow element's scoped CSS is not usable from the page, so
      // fall back to a Playwright chain instead of handing back a dead value.
      const contextual = () => {
        if (!needsContext) return "";
        const prefix = safe(() => DI.playwright.framePrefix(), []) || [];
        const base = prefix.length ? `page.${prefix.join(".")}` : "page";
        if (U.isInShadow(el)) {
          const chain = safe(() => DI.playwright.shadowLocator(el, base), null);
          if (chain) return chain;
        }
        const jsString = (value) => JSON.stringify(String(value));
        if (css && css.selector) {
          const nodes = safe(() => U.deepQueryAll(css.selector, U.rootOf(el)), []) || [];
          const index = nodes.indexOf(el);
          if (index >= 0) {
            return `${base}.locator(${jsString(css.selector)})` + (nodes.length > 1 ? `.nth(${index})` : "");
          }
        }
        if (xp && xp.xpath) return `${base}.locator(${JSON.stringify(String(xp.xpath))})`;
        return "";
      };
      const value = pw ? pw.selector
        : contextual()
          || (css && css.count === 1 ? css.selector : "")
          || (xp && xp.count === 1 ? xp.xpath : "")
          || (css && css.selector) || (xp && xp.xpath) || "";
      if (!value) {
        sendResponse({ ok: false, error: "No locator generated" });
        return true;
      }
      const done = () => sendResponse({ ok: true, value });
      const fallback = () => {
        try {
          const host = document.body || document.documentElement;
          if (!host) {
            sendResponse({ ok: false, error: "Clipboard unavailable" });
            return;
          }
          const area = document.createElement("textarea");
          area.value = value;
          area.setAttribute("readonly", "");
          area.style.position = "fixed";
          area.style.opacity = "0";
          host.appendChild(area);
          area.select();
          const copied = document.execCommand("copy");
          area.remove();
          sendResponse(copied ? { ok: true, value } : { ok: false, error: "Clipboard unavailable" });
        } catch (_) {
          sendResponse({ ok: false, error: "Clipboard unavailable" });
        }
      };
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
          navigator.clipboard.writeText(value).then(done, fallback);
        } else {
          fallback();
        }
      } catch (_) {
        fallback();
      }
      return true;
    }
    if (message.type === "DI_FIX") {
      if (!DI.repair) {
        sendResponse({ ok: false, error: "repair unavailable" });
        return true;
      }
      if (Array.isArray(message.values)) {
        sendResponse({ ok: true, results: DI.repair.fixMany(message.values) });
      } else {
        sendResponse(DI.repair.propose(message.value));
      }
      return true;
    }
    if (message.type === "DI_PING") {
      // Only the top frame represents the page: an un-addressed ping would
      // otherwise race child frames and report an iframe URL or state.
      if (window.top !== window.self) return undefined;
      sendResponse({ ok: true, url: location.href, picking: active });
      return true;
    }
    return undefined;
  });

  DI.picker = { start, stop, describe, clearContext, isActive: () => active };
})();
