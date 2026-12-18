/* DOM Inspector — shared DevTools sidebar and side-panel controller. */
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const api = typeof chrome !== "undefined" ? chrome : null;
  const hasDevtools = !!(api && api.devtools && api.devtools.inspectedWindow);
  const convertPlaywright = (globalThis.DIPanel && globalThis.DIPanel.convertPlaywright) || ((code) => code);
  const pageAction = globalThis.DIPanel && globalThis.DIPanel.pageAction;

  const STORE_SETTINGS = "di:panel:settings";
  const STORE_SAVED = "di:panel:saved";
  const STORE_HISTORY = "di:panel:history";

  const DEFAULT_SETTINGS = {
    lang: "js",
    await: false,
    unique: false,
    continuous: false,
    collapsed: {},
    driver: "",
    driverBase: "css",
    healText: "",
    strategy: "all"
  };

  const GROUPS = [
    { key: "css", label: "CSS", card: "di-css-card", rows: "di-css", meta: "di-css-meta", copy: "di-css-copy" },
    { key: "xpath", label: "XPath", card: "di-xpath-card", rows: "di-xpath", meta: "di-xpath-meta", copy: "di-xpath-copy" },
    { key: "axes", label: "Axes", card: "di-axes-card", rows: "di-axes", meta: "di-axes-meta", copy: "di-axes-copy" },
    { key: "pw", label: "Playwright", card: "di-pw-card", rows: "di-pw", meta: "di-pw-meta", copy: "di-pw-copy" },
    { key: "selenium", label: "Selenium", card: "di-selenium-card", rows: "di-selenium", meta: "di-selenium-meta", copy: "di-selenium-copy" },
    { key: "formats", label: "Cypress / JS / jQuery", card: "di-formats-card", rows: "di-formats", meta: "di-formats-meta", copy: "di-formats-copy" }
  ];
  const EXTRA_CARDS = ["di-info-card", "di-tester-card", "di-heal-card", "di-saved-card",
    "di-pom-card", "di-xpath-maintenance-card", "di-studio-card"];
  const SECTION_CARDS = GROUPS.map((group) => group.card).concat(EXTRA_CARDS);

  const DRIVER_PRESETS = {
    "java-css": { base: "css", template: 'driver.findElement(By.cssSelector("{selector}"))' },
    "java-xpath": { base: "xpath", template: 'driver.findElement(By.xpath("{selector}"))' },
    "python-css": { base: "css", template: 'driver.find_element(By.CSS_SELECTOR, "{selector}")' },
    "python-xpath": { base: "xpath", template: 'driver.find_element(By.XPATH, "{selector}")' },
    cypress: { base: "css", template: 'cy.get("{selector}")' },
    playwright: { base: "css", template: "await page.locator('{selector}')" },
    testng: { base: "xpath", template: '@FindBy(xpath = "{selector}")' }
  };

  const ICONS = {
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/></svg>',
    test: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 4 4"/><path d="M8 10.5h5M10.5 8v5"/></svg>',
    edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4l10-10a2.5 2.5 0 0 0-3.5-3.5L4.5 16.5 4 20Z"/><path d="m13 6 5 5"/></svg>',
    star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3.6 2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.6 9.7l5.8-.8L12 3.6Z"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/><path d="M10 11v5M14 11v5"/></svg>',
    up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m6 14 6-6 6 6"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m6 10 6 6 6-6"/></svg>',
    fix: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4.5a4 4 0 0 0-5.4 5.4L4 15v5h5l5.1-5.1a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.9-2.9 2.5-3.7Z"/></svg>'
  };

  const state = {
    payload: null,
    previousPayload: null,
    tabId: null,
    payloadTabId: null,
    payloadTopUrl: "",
    settings: Object.assign({}, DEFAULT_SETTINGS),
    saved: [],
    savedFilter: "",
    savedBusy: false,
    healRows: [],
    healBusy: false,
    healSeq: 0,
    actionBusy: false,
    resetBusy: false,
    repairInjected: false,
    groups: { css: [], xpath: [], axes: [], pw: [], selenium: [], formats: [] },
    reference: null,
    filter: "",
    picking: false,
    contentAvailable: null,
    pickMode: "element",
    autoCounted: new Set(),
    payloadSeq: 0,
    countNodes: new Map(),
    liveTimer: null,
    liveSeq: 0,
    toastTimer: null,
    settingsTimer: null
  };

  /* ---------------------------------------------------------------- */
  /* Storage                                                          */
  /* ---------------------------------------------------------------- */

  const localStore = api && api.storage && api.storage.local;

  const readStore = async (key) => {
    if (localStore) {
      try {
        const data = await localStore.get(key);
        if (data && Object.prototype.hasOwnProperty.call(data, key)) return data[key];
      } catch (_) { /* fall through */ }
    }
    try {
      const raw = localStorage.getItem(key);
      const value = raw == null ? undefined : JSON.parse(raw);
      if (key === "di:preferences" && value) delete value.sessionHistory;
      return value;
    } catch (_) {
      return undefined;
    }
  };

  const writeStore = async (key, value) => {
    if (localStore) {
      try {
        await localStore.set({ [key]: value });
        return true;
      } catch (_) { /* fall through */ }
    }
    // A fallback copy of consent could disagree with other open panels.
    if (key === "di:preferences") return false;
    try {
      localStorage.setItem(key, JSON.stringify(value));
      // A failed Chrome write can leave an older, higher-priority value.
      return !localStore;
    } catch (_) { return false; }
  };

  const persistSettings = () => {
    if (state.settingsTimer) clearTimeout(state.settingsTimer);
    state.settingsTimer = setTimeout(() => {
      state.settingsTimer = null;
      writeStore(STORE_SETTINGS, { ...state.settings, healText: "" });
    }, 180);
  };

  // Only extension pages can remove the old Web Storage fallback. The
  // worker handles chrome.storage.local at installation and upgrade.
  const clearLegacyPanelData = () => {
    try {
      localStorage.removeItem(STORE_HISTORY);
      localStorage.removeItem("di:panel:focus");
      const settings = JSON.parse(localStorage.getItem(STORE_SETTINGS));
      if (settings?.healText) {
        delete settings.healText;
        localStorage.setItem(STORE_SETTINGS, JSON.stringify(settings));
      }
    } catch (_) { /* unavailable or malformed legacy data */ }
  };

  const scrollCardBelowHeader = (card, smooth) => {
    if (!card) return;
    const top = document.querySelector(".di-top");
    const offset = (top ? top.getBoundingClientRect().height : 0) + 8;
    const y = window.scrollY + card.getBoundingClientRect().top - offset;
    window.scrollTo({ top: Math.max(0, y), behavior: smooth ? "smooth" : "auto" });
  };

  const applyFocusPayload = (value, smooth) => {
    const target = value && typeof value === "object" ? value.target : value;
    if (target === "heal") {
      ensureExpanded("di-heal-card");
      scrollCardBelowHeader($("di-heal-card"), smooth);
      $("di-heal-input").focus({ preventScroll: true });
    } else if (target === "tester") {
      ensureExpanded("di-tester-card");
      scrollCardBelowHeader($("di-tester-card"), smooth);
      if (value && typeof value === "object" && typeof value.value === "string" && value.value.trim()) {
        $("di-input").value = value.value;
        $("di-type").value = ["css", "xpath", "playwright"].includes(value.type) ? value.type : "auto";
        scheduleLiveTest();
      }
      $("di-input").focus({ preventScroll: true });
    }
    return target;
  };

  // Only the side panel should consume popup requests. Wait for initial
  // selection restoration before handling storage change notifications.
  let focusReady = false;
  let activation = 0;
  let restoringTab = false;
  const applyFocusRequest = async (smooth) => {
    const session = api?.storage?.session;
    const tabId = state.tabId;
    if (!session || hasDevtools || !focusReady || restoringTab || tabId == null) return;
    const revision = state.payloadSeq;
    const turn = activation;
    const sameTab = () => turn === activation && state.tabId === tabId;
    const key = `di:panel:focus:${tabId}`;
    try {
      // Serialize the entire claim and display with popup writes. Otherwise
      // remove() could delete a later request, or an old lookup could win.
      await navigator.locks.request(key, async () => {
        if (!sameTab() || await resolveTabId(true) !== tabId || !sameTab()) return;
        const focus = (await session.get(key))[key];
        if (!focus || !sameTab()) return;
        // A new selection in this activation supersedes an older lookup.
        // Consume it without inserting a stale locator on a later return.
        const fresh = () => {
          const age = Date.now() - focus.at;
          return revision === state.payloadSeq && Number.isFinite(focus.at) && age >= 0 && age <= 60000;
        };
        let best;
        if (fresh() && focus.target === "tester") {
          const response = await api.runtime.sendMessage({ type: "DI_GET_LAST", tabId });
          best = DIPickSummary.best(response?.payload);
        }
        // A tab switch during lookup leaves the request for the next
        // activation. The worker invalidates it on navigation or close.
        if (!sameTab() || await resolveTabId(true) !== tabId || !sameTab()) return;
        if (fresh()) {
          if (best) applyFocusPayload({ target: "tester", ...best }, smooth);
          else if (focus.target === "heal") applyFocusPayload(focus, smooth);
        }
        await session.remove(key);
      });
    } catch (_) { /* focus is optional */ }
  };

  const sanitizeSaved = (list) => {
    if (!Array.isArray(list)) return [];
    const out = [];
    const seen = new Set();
    const ids = new Set();
    for (const raw of list) {
      if (!raw || typeof raw !== "object") continue;
      const value = typeof raw.value === "string" ? raw.value : "";
      if (!value.trim()) continue;
      const type = typeof raw.type === "string" && raw.type ? raw.type : "css";
      const testType = ["css", "xpath", "playwright"].includes(raw.testType) ? raw.testType : null;
      const testValue = typeof raw.testValue === "string" && raw.testValue ? raw.testValue : null;
      const key = typeof raw.key === "string" && raw.key ? raw.key : type + "::" + (testValue || value);
      if (seen.has(key)) continue;
      seen.add(key);
      let id = typeof raw.id === "string" && raw.id ? raw.id : "";
      if (!id || ids.has(id)) {
        id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + "-" + out.length;
      }
      ids.add(id);
      out.push({
        id,
        key,
        name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : "Saved locator",
        scope: typeof raw.scope === "string" ? raw.scope : "",
        type,
        value,
        testType,
        testValue,
        count: typeof raw.count === "number" && Number.isFinite(raw.count) ? raw.count : null,
        label: typeof raw.label === "string" ? raw.label : "",
        error: typeof raw.error === "string" ? raw.error : "",
        url: typeof raw.url === "string" ? raw.url : "",
        savedAt: typeof raw.savedAt === "number" && Number.isFinite(raw.savedAt) ? raw.savedAt : Date.now()
      });
    }
    return out;
  };

  const persistSaved = () => writeStore(STORE_SAVED, state.saved);

  const recordHistory = (payload) => {
    const item = DIPickSummary.recent(payload);
    if (!item || !api?.storage?.session) return;
    // Re-read both consent and entries under the same extension-origin
    // lock used by Clear. Another panel may have disabled history meanwhile.
    navigator.locks.request(STORE_HISTORY, async () => {
      const data = await localStore.get("di:preferences");
      if (data["di:preferences"]?.sessionHistory !== true || !preferences.keepHistory()) return;
      const previous = (await api.storage.session.get(STORE_HISTORY))[STORE_HISTORY];
      const entries = Array.isArray(previous) ? previous : [];
      const history = [{ ...item, at: Date.now() }, ...entries.filter(entry =>
        entry.type !== item.type || entry.value !== item.value
      )].slice(0, 12);
      await api.storage.session.set({ [STORE_HISTORY]: history });
    }).catch(() => { /* Do not fall back to persistent storage. */ });
  };

  const clearHistory = async () => {
    try {
      await navigator.locks.request(STORE_HISTORY, () => api.storage.session.remove(STORE_HISTORY));
      return true;
    } catch (_) { return false; }
  };

  /* ---------------------------------------------------------------- */
  /* Messaging                                                        */
  /* ---------------------------------------------------------------- */

  let tabResolveSeq = 0;
  let panelWindowId = null;
  const resolveTabId = async (force) => {
    if (hasDevtools) {
      try {
        const id = api.devtools.inspectedWindow.tabId;
        if (id != null) {
          state.tabId = id;
          return id;
        }
      } catch (_) { /* fall through */ }
    }
    if (!api || !api.tabs || !api.tabs.query) return state.tabId;
    if (!force && state.tabId != null) return state.tabId;
    const resolveSeq = ++tabResolveSeq;
    const queries = [
      { active: true, currentWindow: true },
      { active: true, lastFocusedWindow: true }
    ];
    for (const query of queries) {
      try {
        const tabs = await api.tabs.query(query);
        if (tabs && tabs[0] && tabs[0].id != null) {
          if (resolveSeq === tabResolveSeq) {
            state.tabId = tabs[0].id;
            panelWindowId = tabs[0].windowId;
          }
          return state.tabId;
        }
      } catch (_) { /* try next */ }
    }
    return state.tabId;
  };

  let pickerSessionId = null;
  const visualSession = crypto.randomUUID();
  let visualRevision = 0;
  let hasHighlights = false;
  let highlightedTab = null;
  const invalidateHighlights = () => {
    if (!hasHighlights) return;
    hasHighlights = false;
    const message = { type: "DI_CLEAR", visualSession, visualRevision: ++visualRevision };
    // Activation may already have changed state.tabId. Clear the document
    // that received the request, without sending any locator to the new tab.
    if (highlightedTab != null) api.tabs.sendMessage(highlightedTab, message, { frameId: 0 }).catch(() => {});
    highlightedTab = null;
  };
  const sendToTab = async (message) => {
    const origin = state.tabId;
    const revision = state.payloadSeq;
    const visual = message.type === "DI_CLEAR" || (message.type === "DI_TEST" && message.highlight);
    if (visual) {
      hasHighlights = message.type === "DI_TEST";
      message = { ...message, visualSession, visualRevision: ++visualRevision };
    }
    const tabId = await resolveTabId(true);
    if (visual && message.visualRevision !== visualRevision) return;
    if ((visual || message.type === "DI_TEST" || message.type === "DI_FIX" || message.type === "DI_SCAN_POM") &&
        (revision !== state.payloadSeq || (origin != null && origin !== tabId))) {
      throw new Error("Page changed. Check the locator again.");
    }
    if (tabId == null) throw new Error("No active web page. Open a normal http(s) tab first.");
    if (!api || !api.tabs || !api.tabs.sendMessage) throw new Error("Tab messaging is unavailable in this context.");
    if (message.type === "DI_START") {
      pickerSessionId = `${Date.now()}-${Math.random()}`;
      message = Object.assign({}, message, { sessionId: pickerSessionId });
    }
    if (visual) highlightedTab = message.highlight ? tabId : null;
    const response = await api.tabs.sendMessage(tabId, message);
    if (response === undefined) throw new Error("The page did not respond. Reload the page and try again.");
    return response;
  };

  const runtimeSend = async (message) => {
    if (!api || !api.runtime || !api.runtime.sendMessage) return null;
    try {
      return await api.runtime.sendMessage(message);
    } catch (_) {
      return null;
    }
  };

  const friendlyError = (error) => {
    const text = error && error.message ? error.message : String(error);
    if (/receiving end|port closed|establish connection|could not establish/i.test(text)) {
      return "No content script in this tab. Reload the page after installing or updating the extension.";
    }
    return text;
  };

  /* ---------------------------------------------------------------- */
  /* UI helpers                                                       */
  /* ---------------------------------------------------------------- */

  const setStatus = (text, tone) => {
    const node = $("di-status");
    if (!node) return;
    node.textContent = text;
    node.className = "di-sub" + (tone ? " " + tone : "");
  };

  const showResult = (text, tone) => {
    const node = $("di-result");
    if (!node) return;
    node.textContent = text;
    node.className = "result" + (tone ? " " + tone : "");
  };

  const setHint = (text) => {
    const node = $("di-hint");
    if (!node) return;
    node.textContent = text || "";
    node.hidden = !text;
  };

  const toast = (text, tone) => {
    const node = $("di-toast");
    if (!node) return;
    node.textContent = text;
    node.hidden = false;
    node.className = "toast show" + (tone ? " " + tone : "");
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      node.className = "toast";
      node.hidden = true;
    }, 1900);
  };

  const copyText = async (text, okMessage) => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch (_) { /* fall through */ }
    if (!ok) {
      try {
        const area = document.createElement("textarea");
        area.value = text;
        area.setAttribute("readonly", "readonly");
        area.style.position = "fixed";
        area.style.top = "-1000px";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.focus();
        area.select();
        ok = document.execCommand("copy");
        area.remove();
      } catch (_) {
        ok = false;
      }
    }
    if (ok) toast(okMessage || "Copied to clipboard", "ok");
    else toast("Copy failed — select the text and copy it manually", "bad");
    return ok;
  };

  const download = (filename, mime, text) => {
    try {
      const blob = new Blob([text], { type: mime });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.style.display = "none";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 15000);
      return true;
    } catch (_) {
      return false;
    }
  };

  const stamp = () => {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
  };

  const listOf = (value) => (Array.isArray(value) ? value : []);

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };

  const iconButton = (name, title, onClick) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "icon-btn";
    button.title = title;
    button.setAttribute("aria-label", title);
    button.innerHTML = ICONS[name] || "";
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      onClick(button);
    });
    return button;
  };

  /* ---------------------------------------------------------------- */
  /* Locator basics                                                   */
  /* ---------------------------------------------------------------- */

  const detectType = (value) => {
    const v = String(value || "").trim();
    if (!v) return "css";
    if (/^(?:await\s+)?(?:page\.|getBy|locator\()/.test(v)) return "playwright";
    if (v.startsWith("/") || v.startsWith("(/") || v.startsWith("./") || v.startsWith("(")) return "xpath";
    return "css";
  };

  const cssEscape = (value) => {
    const text = String(value);
    if (globalThis.CSS && typeof CSS.escape === "function") return CSS.escape(text);
    return text.replace(/[^a-zA-Z0-9_\u00a0-\uffff-]/g, (ch) => "\\" + ch);
  };

  const xpathLiteral = (value) => {
    const text = String(value);
    if (!text.includes("'")) return `'${text}'`;
    if (!text.includes('"')) return `"${text}"`;
    return "concat(" + text.split('"').map((part, i, arr) =>
      `"${part}"` + (i < arr.length - 1 ? `,'"',` : "")
    ).join("") + ")";
  };

  const selString = (value) => String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"');

  const countTone = (count) => {
    if (count === 0) return "count-zero";
    if (count === 1) return "count-ok";
    if (typeof count === "number" && count > 1) return "count-many";
    return "count-unknown";
  };

  const countText = (count) => {
    if (typeof count !== "number") return "?";
    return `${count} match${count === 1 ? "" : "es"}`;
  };

  const countTitle = (count) => {
    if (typeof count !== "number") return "Match count not measured yet";
    if (count === 0) return "No elements match";
    if (count === 1) return "Unique — exactly one element matches";
    return "Not unique — " + count + " elements match";
  };

  const displayValue = (row) => {
    if (row.scope === "Playwright" && row.raw) {
      return convertPlaywright(row.raw, state.settings.lang, state.settings.await);
    }
    return row.value;
  };

  /* ---------------------------------------------------------------- */
  /* Payload → rows                                                   */
  /* ---------------------------------------------------------------- */

  const addCssRows = (payload) => {
    const rows = [];
    const seen = new Set();
    const push = (item, best) => {
      if (!item || !item.selector || seen.has(item.selector)) return;
      seen.add(item.selector);
      rows.push({
        scope: "CSS", type: "css", testType: "css", testValue: item.selector,
        value: item.selector, count: item.count, label: item.strategy,
        isBest: best, key: "css::" + item.selector
      });
    };
    const css = payload.css || {};
    if (css.best) push(css.best, true);
    for (const item of listOf(css.candidates)) push(item, false);
    return rows;
  };

  const addXpathRows = (payload) => {
    const rows = [];
    const seen = new Set();
    const push = (xpath, count, label, extra) => {
      if (!xpath || seen.has(xpath)) return;
      seen.add(xpath);
      rows.push(Object.assign({
        scope: "XPath", type: "xpath", testType: "xpath", testValue: xpath,
        value: xpath, count, label, key: "xpath::" + xpath
      }, extra || {}));
    };
    const xp = payload.xpath || {};
    if (xp.best) push(xp.best.xpath, xp.best.count, xp.best.strategy, { isBest: true });
    for (const item of listOf(xp.candidates)) push(item.xpath, item.count, item.strategy);
    if (xp.indexed) push(xp.indexed.xpath, xp.indexed.count, "indexed · position " + xp.indexed.position);
    if (xp.absolute) push(xp.absolute, null, "absolute", { autoCount: true });
    return rows;
  };

  const addAxesRows = (payload) => {
    const rows = [];
    const seen = new Set();
    for (const item of listOf(payload.axes)) {
      if (!item || !item.xpath || seen.has(item.xpath)) continue;
      seen.add(item.xpath);
      rows.push({
        scope: "Axes", type: "xpath", testType: "xpath", testValue: item.xpath,
        value: item.xpath, count: item.count, label: item.strategy,
        isBest: rows.length === 0 && item.count === 1, key: "axes::" + item.xpath
      });
    }
    return rows;
  };

  const addPlaywrightRows = (payload) => {
    const rows = [];
    const seen = new Set();
    for (const item of listOf(payload.playwright)) {
      if (!item || !item.selector || seen.has(item.selector)) continue;
      seen.add(item.selector);
      rows.push({
        scope: "Playwright", type: "playwright", testType: "playwright",
        testValue: item.selector, value: item.selector, raw: item.selector,
        count: item.count, label: item.type, key: "playwright::" + item.selector
      });
    }
    return rows;
  };

  const seleniumInfo = (item) => {
    const value = String(item.value || "");
    switch (item.type) {
      case "id":
        return { testType: "css", testValue: "#" + cssEscape(value), code: `By.id("${selString(value)}")` };
      case "name":
        return { testType: "css", testValue: `[name="${selString(value)}"]`, code: `By.name("${selString(value)}")` };
      case "className": {
        const classes = value.trim().split(/\s+/).filter(Boolean);
        return {
          testType: "css",
          testValue: classes.map((c) => "." + cssEscape(c)).join(""),
          code: `By.className("${selString(classes[0] || value)}")`
        };
      }
      case "tagName":
        return { testType: "css", testValue: value, code: `By.tagName("${selString(value)}")` };
      case "linkText":
        return {
          testType: "xpath",
          testValue: `//a[normalize-space()=${xpathLiteral(value)}]`,
          code: `By.linkText("${selString(value)}")`
        };
      case "partialLinkText":
        return {
          testType: "xpath",
          testValue: `//a[contains(normalize-space(.),${xpathLiteral(value)})]`,
          code: `By.partialLinkText("${selString(value)}")`
        };
      case "cssSelector":
        return { testType: "css", testValue: value, code: `By.cssSelector("${selString(value)}")` };
      case "xpath":
        return { testType: "xpath", testValue: value, code: `By.xpath("${selString(value)}")` };
      default:
        return { testType: null, testValue: null, code: null };
    }
  };

  const addSeleniumRows = (payload) => {
    const rows = [];
    for (const item of listOf(payload.selenium)) {
      if (!item || !item.value) continue;
      const info = seleniumInfo(item);
      if (!info.code) continue;
      rows.push({
        scope: "Selenium", type: "selenium-" + item.type, testType: info.testType,
        testValue: info.testValue, value: info.code, raw: item.value,
        count: item.count, label: "By." + item.type,
        key: "selenium::" + item.type + "::" + item.value
      });
    }
    return rows;
  };

  const FORMAT_LABELS = {
    "cypress-css": "Cypress · CSS",
    "cypress-xpath": "Cypress · XPath",
    jquery: "jQuery",
    js: "JS path",
    "js-xpath": "JS XPath",
    testRigor: "testRigor",
    "cypress-shadow": "Cypress · shadow",
    "selenium-frame": "Selenium frame switch",
    "selenium-shadow": "Selenium shadow root"
  };

  const addFormatRows = (payload) => {
    const rows = [];
    for (const item of listOf(payload.formats)) {
      if (!item || !item.code) continue;
      rows.push({
        scope: "Formats", type: item.type, value: item.code,
        count: null, label: FORMAT_LABELS[item.type] || item.type,
        key: "format::" + item.type + "::" + item.code, testable: false
      });
    }
    return rows;
  };

  const buildGroups = (payload) => {
    if (!payload) return { css: [], xpath: [], axes: [], pw: [], selenium: [], formats: [] };
    return {
      css: addCssRows(payload),
      xpath: addXpathRows(payload),
      axes: addAxesRows(payload),
      pw: addPlaywrightRows(payload),
      selenium: addSeleniumRows(payload),
      formats: addFormatRows(payload)
    };
  };

  const allRows = () => GROUPS.reduce((list, group) => list.concat(state.groups[group.key] || []), []);
  const uniqueCount = (rows) => rows.filter((row) => row.count === 1).length;

  /* ---------------------------------------------------------------- */
  /* Row rendering                                                    */
  /* ---------------------------------------------------------------- */

  const rowStrategy = (row) => {
    if (row.scope === "Selenium" || row.scope === "Formats") return "other";
    if (row.scope === "Playwright") {
      return /^getby/i.test(row.label || "") ? "semantic" : "path";
    }
    const label = String(row.label || "").toLowerCase();
    if (label.includes("attr:") || label.startsWith("contains:")) return "attr";
    if (label === "id" || label === "id+tag" || label === "parent-id") return "id";
    if (label === "class" || label === "classes" || label === "tag+class") return "class";
    if (label.includes("text")) return "text";
    if (label.includes("path") || label.includes("positional") || label.includes("absolute") ||
        label.includes("indexed") || label.includes("nth") || label.includes("ancestor") ||
        label.includes("descendant") || label.includes("sibling") || label.includes("following") ||
        label.includes("preceding") || label.includes("common-ancestor")) return "path";
    return "other";
  };

  const matchesFilter = (row) => {
    if (state.settings.strategy !== "all" && rowStrategy(row) !== state.settings.strategy) return false;
    if (!state.filter) return true;
    const haystack = [row.value, row.raw, row.label, row.type, row.scope]
      .filter(Boolean).join(" ").toLowerCase();
    return haystack.includes(state.filter);
  };

  const visibleRows = (rows) => rows.filter((row) => {
    if (state.settings.unique && row.count !== 1) return false;
    return matchesFilter(row);
  });

  const updateCountBadge = (badge, count) => {
    badge.className = "pill count " + countTone(count);
    badge.textContent = countText(count);
    badge.title = countTitle(count);
    const meta = badge.parentElement;
    if (meta) {
      for (const pill of meta.querySelectorAll(".pill:not(.count)")) {
        if (pill.textContent === "unique" || pill.textContent === "no match") pill.remove();
      }
      if (count === 1) meta.appendChild(el("span", "pill ok", "unique"));
      if (count === 0) meta.appendChild(el("span", "pill bad", "no match"));
    }
  };

  const selectionMessage = (response) => ({
    included: "matches picked element",
    different: "different element",
    detached: "picked element detached"
  })[response.selection] || "";
  const selectionWarning = (response) => response.selection === "different" || response.selection === "detached";
  const noMatches = (response) => response.error === "No elements matched";

  const isSaved = (row) => state.saved.some((entry) => entry.key === row.key);

  const refreshSaveButtons = () => {
    const buttons = document.querySelectorAll(".icon-btn[data-save-key]");
    for (const button of buttons) {
      const saved = state.saved.some((entry) => entry.key === button.dataset.saveKey);
      button.classList.toggle("is-saved", saved);
      button.setAttribute("aria-pressed", saved ? "true" : "false");
      button.title = saved ? "Remove from saved locators" : "Save locator";
      button.setAttribute("aria-label", button.title);
      const row = button.closest(".loc-row");
      if (row) row.classList.toggle("is-saved", saved);
    }
  };

  const locatorMap = (payload) => {
    const groups = buildGroups(payload);
    const map = new Map();
    for (const group of GROUPS) {
      for (const row of groups[group.key] || []) {
        const key = row.type + "::" + (row.raw || row.value);
        map.set(key, row);
      }
    }
    return map;
  };

  const renderDiff = () => {
    const card = $("di-diff");
    if (!card) return;
    const previous = state.previousPayload;
    const current = state.payload;
    if (!previous || !current || previous.url !== current.url) {
      card.hidden = true;
      return;
    }
    const before = locatorMap(previous);
    const after = new Map();
    for (const row of allRows()) after.set(row.type + "::" + (row.raw || row.value), row);
    const added = [];
    const removed = [];
    const changed = [];
    for (const [key, row] of after) {
      if (!before.has(key)) added.push(row);
      else {
        const old = before.get(key);
        if (typeof old.count === "number" && typeof row.count === "number" && old.count !== row.count) {
          changed.push({ row, oldCount: old.count });
        }
      }
    }
    for (const [key, row] of before) if (!after.has(key)) removed.push(row);
    if (!added.length && !removed.length && !changed.length) {
      card.hidden = true;
      return;
    }
    card.hidden = false;
    const summary = $("di-diff-summary");
    summary.textContent = `Changes since previous pick · +${added.length} −${removed.length}` +
      (changed.length ? ` · ${changed.length} count change${changed.length === 1 ? "" : "s"}` : "");
    const body = $("di-diff-body");
    body.textContent = "";
    const addGroup = (label, items, tone) => {
      if (!items.length) return;
      const group = el("div", "diff-group");
      group.appendChild(el("div", "diff-label", label));
      for (const item of items.slice(0, 6)) {
        group.appendChild(el("div", "diff-item " + tone, item.text));
      }
      if (items.length > 6) group.appendChild(el("div", "diff-label", `+${items.length - 6} more`));
      body.appendChild(group);
    };
    addGroup("Added", added.map((row) => ({ text: row.value })), "add");
    addGroup("Removed", removed.map((row) => ({ text: row.value })), "remove");
    addGroup("Count changed", changed.map((entry) => ({ text: `${entry.row.value} · ${entry.oldCount} → ${entry.row.count}` })), "change");
  };

  const refreshStats = () => {
    const stats = $("di-stats");
    if (!stats) return;
    const rows = allRows();
    stats.textContent = rows.length ? `${rows.length} locators · ${uniqueCount(rows)} unique` : "";
  };

  const disqualifiedRecommendations = new Set();
  const disqualifyRecommendation = (row, badge) => {
    disqualifiedRecommendations.add(row.key);
    const wrapper = badge && badge.closest(".loc-row");
    if (!wrapper) return;
    wrapper.classList.remove("is-recommended");
    for (const pill of wrapper.querySelectorAll(".loc-meta .pill.accent")) {
      if (pill.textContent === "Recommended") pill.remove();
    }
  };

  const setRowCount = (row, count) => {
    row.count = count;
    const node = state.countNodes.get(row.key);
    if (node) updateCountBadge(node.badge, count);
    refreshRowVisibility(row.key);
    refreshStats();
    renderDiff();
  };

  const testRow = async (row, badge) => {
    if (!row.testType || !row.testValue) return;
    resetNavigation();
    clearTimeout(state.liveTimer);
    setStatus("Testing " + row.type + " locator…");
    const sequence = ++state.liveSeq;
    const selectionSeq = state.payloadSeq;
    const pickId = state.payload && state.payload.pickId;
    try {
      const response = await sendToTab({
        type: "DI_TEST", locatorType: row.testType, value: row.testValue, highlight: true, pickId
      });
      if (sequence !== state.liveSeq || selectionSeq !== state.payloadSeq) return null;
      if (!response) throw new Error("No response from the page.");
      if (typeof response.count === "number") {
        const count = response.error && !noMatches(response) ? null : response.count;
        setRowCount(row, count);
        if (badge) updateCountBadge(badge, count);
      }
      if (response.count !== 1 || selectionWarning(response)) disqualifyRecommendation(row, badge);
      const savedEntry = state.saved.find((entry) => entry.key === row.key);
      if (savedEntry) {
        savedEntry.count = typeof response.count === "number" ? response.count : savedEntry.count;
        savedEntry.error = response.ok ? "" : (response.error || "No match");
        persistSaved();
        renderSaved();
      }
      const tone = selectionWarning(response) ? "warn" : response.ok ? "ok" : "bad";
      const identity = selectionMessage(response);
      const message = (response.ok
        ? `Valid ${String(response.type || "").toUpperCase()}: ${response.count} match${response.count === 1 ? "" : "es"} · highlighted`
        : noMatches(response) ? "0 matches in the current page" : `Invalid: ${response.error || "invalid locator"}`)
        + (identity ? " · " + identity : "");
      showResult(message, tone);
      setStatus(message, tone);
      const live = $("di-live-badge");
      if (live) {
        live.hidden = false;
        live.className = "pill live " + tone;
        live.textContent = response.ok ? `${response.type} · ${response.count}` : noMatches(response) ? "0 matches" : "invalid";
      }
      return response;
    } catch (error) {
      if (sequence !== state.liveSeq || selectionSeq !== state.payloadSeq) return null;
      const message = friendlyError(error);
      showResult(message, "bad");
      setStatus(message, "bad");
      return null;
    }
  };

  const fillTester = (row) => {
    const input = $("di-input");
    if (!input) return;
    ensureExpanded("di-tester-card");
    input.value = row.testValue || row.raw || row.value;
    const type = row.testType || "auto";
    $("di-type").value = ["css", "xpath", "playwright"].includes(type) ? type : "auto";
    scrollCardBelowHeader($("di-tester-card"), true);
    input.focus({ preventScroll: true });
    input.select();
    scheduleLiveTest();
  };

  const suggestedName = (row) => {
    const tag = state.payload && state.payload.element ? state.payload.element.tag : "element";
    return [tag, row.label || row.type].filter(Boolean).join(" · ");
  };

  const toggleSaved = async (row) => {
    const index = state.saved.findIndex((entry) => entry.key === row.key);
    if (index >= 0) {
      state.saved.splice(index, 1);
      toast("Removed from saved locators");
    } else {
      const pageUrl = state.payloadTopUrl
        || (state.payload && state.payload.url)
        || (await currentPageUrl());
      if (state.saved.some((entry) => entry.key === row.key)) return;
      if (/[?#]|:\/\/[^/]*@/.test(pageUrl) && !window.confirm(
        "Save this locator with the full page URL? It may contain sensitive details or access tokens. The URL stays in local storage and is included in saved JSON and CSV exports."
      )) return;
      state.saved.unshift({
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
        key: row.key,
        name: suggestedName(row),
        scope: row.scope,
        type: row.type,
        value: displayValue(row),
        testType: row.testType || null,
        testValue: row.testValue || null,
        count: typeof row.count === "number" ? row.count : null,
        label: row.label || "",
        url: pageUrl,
        savedAt: Date.now()
      });
      toast("Saved locator", "ok");
    }
    persistSaved();
    renderSaved();
    refreshSaveButtons();
  };

  const buildRow = (row) => {
    const wrapper = el("div", "loc-row");
    if (row.isBest) wrapper.classList.add("is-best");
    if (isSaved(row)) wrapper.classList.add("is-saved");
    const firstUniquePlaywright = row.scope === "Playwright" &&
      (state.groups.pw || []).find(candidate => candidate.count === 1);
    const recommended = !disqualifiedRecommendations.has(row.key) && row.count === 1 && (
      ((row.scope === "CSS" || row.scope === "XPath") && row.isBest) ||
      (firstUniquePlaywright && firstUniquePlaywright.key === row.key)
    );
    if (recommended) wrapper.classList.add("is-recommended");

    const main = el("div", "loc-main");
    const value = displayValue(row);
    const code = el("code", "loc-value", value);
    code.title = value;
    main.appendChild(code);

    const meta = el("div", "loc-meta");
    let badge = null;
    if (typeof row.count === "number" || row.testType) {
      badge = el("span", "pill count " + countTone(row.count), countText(row.count));
      badge.title = countTitle(row.count);
      state.countNodes.set(row.key, { badge, row });
      meta.appendChild(badge);
    }

    if (row.label) meta.appendChild(el("span", "pill", row.label));
    if (recommended) {
      const recommendation = el("span", "pill accent", "Recommended");
      recommendation.title = "First unique generated candidate for this selection. Retest to check the current page.";
      meta.appendChild(recommendation);
    }
    if (row.count === 1) meta.appendChild(el("span", "pill ok", "unique"));
    if (row.count === 0) meta.appendChild(el("span", "pill bad", "no match"));
    main.appendChild(meta);
    wrapper.appendChild(main);

    const actions = el("div", "loc-actions");
    if (row.testable !== false && row.testType) {
      const test = iconButton("test", "Test & highlight", () => testRow(row, badge));
      if (recommended) { test.classList.add("loc-action-text"); test.appendChild(el("span", "", "Test & highlight")); }
      actions.appendChild(test);
    }
    if (row.testType) {
      actions.appendChild(iconButton("edit", "Edit in tester", () => fillTester(row)));
    }
    if (row.scope === "Playwright" && !state.payload?.insights?.closed && !state.payload?.frame?.crossOrigin && DIPanel.validPlaywrightLocator(row.value)) {
      const select = document.createElement("select");
      select.setAttribute("aria-label", "Add Playwright step");
      select.title = "Add to test builder; actions requiring a value use the builder's Value field";
      const placeholder = document.createElement("option");
      placeholder.value = ""; placeholder.textContent = "Add step…"; select.appendChild(placeholder);
      for (const [action, label] of [["click", "Click"], ["fill", "Fill"], ["press", "Press key"], ["hover", "Hover"], ["check", "Check"], ["uncheck", "Uncheck"], ["select", "Select option"], ["visible", "Assert visible"], ["hidden", "Assert hidden"], ["text", "Assert text"], ["value", "Assert value"], ["checked", "Assert checked"], ["enabled", "Assert enabled"], ["count", "Assert count"]]) {
        const option = document.createElement("option"); option.value = action; option.textContent = label; select.appendChild(option);
      }
      const payload = state.payload;
      select.addEventListener("change", () => {
        const action = select.value; select.value = "";
        if (!action || state.payload !== payload || payload?.insights?.closed || payload?.frame?.crossOrigin) return;
        if (studio?.addPlaywrightStep(row.value, action, payload.testIdAttribute)) toast("Step added to test builder", "ok");
        else toast("Could not add step; check the test builder", "bad");
      });
      actions.appendChild(select);
    }
    const saveButton = iconButton("star", "Save locator", () => toggleSaved(row));
    saveButton.dataset.saveKey = row.key;
    saveButton.setAttribute("aria-pressed", isSaved(row) ? "true" : "false");
    if (isSaved(row)) saveButton.classList.add("is-saved");
    actions.appendChild(saveButton);

    const copy = iconButton("copy", "Copy locator", async (button) => {
      const ok = await copyText(displayValue(row), "Copied locator");
      if (ok) {
        button.classList.add("success");
        setTimeout(() => button.classList.remove("success"), 900);
      }
    });
    if (recommended) { copy.classList.add("loc-action-text"); copy.appendChild(el("span", "", "Copy")); }
    actions.appendChild(copy);
    wrapper.appendChild(actions);
    return wrapper;
  };

  const groupMetaText = (all, visible) => {
    const measured = all.filter((row) => typeof row.count === "number");
    let text = `${all.length} locator${all.length === 1 ? "" : "s"}`;
    if (measured.length) text += ` · ${uniqueCount(all)} unique`;
    if (visible.length !== all.length) text += ` · ${visible.length} shown`;
    return text;
  };

  const renderGroup = (group) => {
    const card = $(group.card);
    const container = $(group.rows);
    const copy = $(group.copy);
    if (!card || !container) return;
    const all = state.groups[group.key] || [];
    if (!all.length) {
      if (copy) copy.disabled = true;
      if (group.key === "axes" && (state.reference || (state.payload && state.payload.reference))) {
        card.hidden = false;
        container.textContent = "";
        container.appendChild(el("div", "rows-empty", "Reference set — pick the target element to generate axes XPath."));
        const meta = $(group.meta);
        if (meta) meta.textContent = "reference set";
        card.classList.toggle("collapsed", !!state.settings.collapsed[group.card]);
        const toggle = card.querySelector(".section-toggle");
        if (toggle) toggle.setAttribute("aria-expanded", state.settings.collapsed[group.card] ? "false" : "true");
      } else {
        card.hidden = true;
        container.textContent = "";
      }
      return;
    }
    card.hidden = false;
    const rows = visibleRows(all);
    if (copy) copy.disabled = rows.length === 0;
    container.textContent = "";
    if (!rows.length) {
      container.appendChild(el("div", "rows-empty",
        state.settings.unique || state.filter
          ? "No locators match the current filter."
          : "No locators were generated for this element."));
    } else {
      for (const row of rows) container.appendChild(buildRow(row));
    }
    const meta = $(group.meta);
    if (meta) meta.textContent = groupMetaText(all, rows);
    card.classList.toggle("collapsed", !!state.settings.collapsed[group.card]);
    const toggle = card.querySelector(".section-toggle");
    if (toggle) toggle.setAttribute("aria-expanded", state.settings.collapsed[group.card] ? "false" : "true");
  };

  const syncToolbarCopy = () => {
    const button = $("di-copy-all");
    if (!button) return;
    const any = !!state.payload && GROUPS.some((group) => visibleRows(state.groups[group.key] || []).length > 0);
    button.disabled = !any;
  };

  const refreshRowVisibility = (key) => {
    if (!state.settings.unique) return;
    const group = GROUPS.find((item) => (state.groups[item.key] || []).some((row) => row.key === key));
    if (!group) return;
    renderGroup(group);
    syncToolbarCopy();
  };

  /* ---------------------------------------------------------------- */
  /* Element info                                                     */
  /* ---------------------------------------------------------------- */

  const summaryText = () => {
    const payload = state.payload;
    if (!payload) return "";
    const element = payload.element || {};
    const lines = [
      `${element.tag || "element"}${element.id ? "#" + element.id : ""}`,
      "URL: " + (payload.url || ""),
      ...(state.payloadTopUrl && state.payloadTopUrl !== payload.url ? ["Page: " + state.payloadTopUrl] : []),
      "Role: " + (element.role || "—"),
      "Accessible name: " + (element.accessibleName || "—"),
      "Classes: " + (element.classes || "—"),
      "Text: " + (element.text || "—"),
      "Visible: " + (element.visible == null ? "—" : element.visible ? "yes" : "no")
    ];
    if (payload.insights?.closed) lines.push("Closed shadow root — host locators only.");
    if (payload.reference) {
      const ref = payload.reference;
      lines.push("Reference: " + (ref.tag || "element") + (ref.id ? "#" + ref.id : ""));
    }
    const css = payload.css || {};
    const xpath = payload.xpath || {};
    if (css.best) lines.push(`CSS: ${css.best.selector} (${css.best.count})`);
    if (xpath.best) lines.push(`XPath: ${xpath.best.xpath} (${xpath.best.count})`);
    if (xpath.absolute) lines.push(`Absolute XPath: ${xpath.absolute}`);
    if (payload.frame && payload.frame.xpath && payload.frame.xpath.xpath) {
      lines.push(`Frame XPath: ${payload.frame.xpath.xpath}`);
    }
    const axes = listOf(payload.axes)[0];
    if (axes) lines.push(`Axes XPath: ${axes.xpath} (${axes.count})`);
    const pw = listOf(payload.playwright)[0];
    if (pw) {
      lines.push(`Playwright: ${convertPlaywright(pw.selector, state.settings.lang, state.settings.await)} (${pw.count})`);
    }
    return lines.join("\n");
  };

  const renderInfo = () => {
    const payload = state.payload;
    $("di-info-card").hidden = !payload;
    $("di-empty").hidden = !!payload;
    $("di-export").disabled = !payload;
    $("di-copy-all").disabled = !payload;
    if (!payload) {
      $("di-info").textContent = "";
      $("di-context").textContent = "";
      $("di-stats").textContent = "";
      return;
    }
    const element = payload.element || {};
    const info = $("di-info");
    info.textContent = "";
    const pairs = [
      ["Tag", element.tag],
      ["ID", element.id],
      ["Classes", element.classes],
      ["Role", element.role],
      ["Accessible name", element.accessibleName],
      ["Text", element.text],
      ["Name", element.name],
      ["Visible", element.visible == null ? "" : element.visible ? "yes" : "no"],
      ["URL", payload.url]
    ];
    if (state.payloadTopUrl && state.payloadTopUrl !== payload.url) {
      pairs.push(["Page", state.payloadTopUrl]);
    }
    for (const [key, value] of pairs) {
      const dt = el("dt", null, key);
      const dd = el("dd");
      if (key === "ID" && value) dd.appendChild(el("code", null, "#" + value));
      else if (key === "Classes" && value) dd.appendChild(el("code", null, value));
      else dd.textContent = value || "—";
      info.append(dt, dd);
    }

    const context = $("di-context");
    context.textContent = "";
    const badges = [];
    if (payload.shadow && payload.shadow.inShadow) {
      const hosts = (payload.shadow.hosts || []).length;
      badges.push(["shadow DOM · " + hosts + " host" + (hosts === 1 ? "" : "s"), "accent"]);
    }
    if (payload.frame && payload.frame.depth) badges.push(["iframe depth " + payload.frame.depth, "accent"]);
    const css = payload.css || {};
    const xpath = payload.xpath || {};
    if (css.best && css.best.count !== 1) badges.push(["best CSS is not unique", "warn"]);
    if (!css.best) badges.push(["no CSS candidate", "bad"]);
    if (payload.shadow && payload.shadow.inShadow && !xpath.absolute) {
      badges.push(["XPath unavailable in shadow DOM", "warn"]);
    }
    if (element.visible === false) badges.push(["element is hidden", "warn"]);
    if (payload.reference) {
      const ref = payload.reference;
      badges.push(["reference: " + (ref.tag || "element") + (ref.id ? "#" + ref.id : ""), "accent"]);
    }
    if (!badges.length) badges.push(["ready", "ok"]);
    for (const [text, tone] of badges) context.appendChild(el("span", "badge " + (tone || ""), text));

    const paths = $("di-paths");
    paths.textContent = "";
    const pathRows = [];
    if (payload.frame && Array.isArray(payload.frame.chain) && payload.frame.chain.length) {
      pathRows.push(["Frames", payload.frame.chain.map((frame) =>
        `${frame.tag || "iframe"}${frame.id ? "#" + frame.id : ""}${frame.name ? `[name="${frame.name}"]` : ""}`
      ).join(" > ")]);
    }
    if (payload.shadow && Array.isArray(payload.shadow.hosts) && payload.shadow.hosts.length) {
      pathRows.push(["Shadow hosts", payload.shadow.hosts.map((host) =>
        `${host.tag || "host"}${host.id ? "#" + host.id : ""}`
      ).join(" > ")]);
    }
    if (payload.shadow && Array.isArray(payload.shadow.hostCss) && payload.shadow.hostCss.length) {
      pathRows.push(["Shadow CSS", payload.shadow.hostCss.join(" > ")]);
    }
    if (payload.frame && payload.frame.xpath && payload.frame.xpath.xpath) {
      pathRows.push(["Frame XPath", payload.frame.xpath.xpath]);
    }
    if (pathRows.length) {
      paths.hidden = false;
      for (const [label, value] of pathRows) {
        const line = el("div");
        line.appendChild(el("b", null, label + ":"));
        line.appendChild(el("code", null, value));
        paths.appendChild(line);
      }
    } else {
      paths.hidden = true;
    }
    refreshStats();
  };

  /* ---------------------------------------------------------------- */
  /* Copy / export / saved                                            */
  /* ---------------------------------------------------------------- */

  const groupText = (key) => visibleRows(state.groups[key] || []).map(displayValue).join("\n");

  const allLocatorText = () => {
    if (!state.payload) return "";
    const lines = ["DOM Inspector — " + (state.payload.url || "")];
    let any = false;
    for (const group of GROUPS) {
      const rows = visibleRows(state.groups[group.key] || []);
      if (!rows.length) continue;
      any = true;
      lines.push("", group.label);
      for (const row of rows) lines.push(displayValue(row));
    }
    return any ? lines.join("\n").trim() : "";
  };

  const snapshot = () => ({
    extension: "DOM Inspector",
    version: "1.1.0",
    exportedAt: new Date().toISOString(),
    page: state.payload ? {
      url: state.payload.url,
      topUrl: state.payloadTopUrl || "",
      frame: state.payload.frame,
      shadow: state.payload.shadow
    } : null,
    element: state.payload ? state.payload.element : null,
    locators: allRows().map((row) => ({
      scope: row.scope,
      type: row.type,
      label: row.label || "",
      value: displayValue(row),
      raw: row.raw || row.value,
      count: typeof row.count === "number" ? row.count : null,
      testType: row.testType || null,
      testValue: row.testValue || null
    })),
    saved: state.saved
  });

  const savedDisplayValue = (entry) => {
    if (!entry) return "";
    const isPlaywright = entry.testType === "playwright" || entry.type === "playwright";
    if (isPlaywright && entry.testValue) {
      return convertPlaywright(entry.testValue, state.settings.lang, state.settings.await);
    }
    return entry.value;
  };

  const matchesSavedFilter = (entry) => {
    const filter = state.savedFilter.trim().toLowerCase();
    if (!filter) return true;
    return [entry.name, entry.type, entry.value, savedDisplayValue(entry), entry.url, entry.scope, entry.label]
      .filter(Boolean).join(" ").toLowerCase().includes(filter);
  };

  const moveSaved = (entry, delta) => {
    const from = state.saved.indexOf(entry);
    const visible = state.saved.filter(matchesSavedFilter);
    const visibleIndex = visible.indexOf(entry);
    const neighbour = visible[visibleIndex + delta];
    const to = neighbour ? state.saved.indexOf(neighbour) : -1;
    if (from < 0 || to < 0) return;
    const next = state.saved.slice();
    [next[from], next[to]] = [next[to], next[from]];
    state.saved = next;
    persistSaved();
    renderSaved();
    refreshSaveButtons();
  };

  const syncResetButton = () => {
    const button = $("di-reset");
    if (button) button.disabled = state.resetBusy || state.savedBusy || state.healBusy;
  };

  const renderSaved = () => {
    syncResetButton();
    const list = $("di-saved");
    const meta = $("di-saved-meta");
    const empty = $("di-saved-empty");
    list.textContent = "";
    meta.textContent = String(state.saved.length);
    empty.hidden = state.saved.length > 0;

    if (!state.saved.length && state.savedFilter) state.savedFilter = "";
    const hasTestable = state.saved.some((entry) => savedTestTarget(entry));
    for (const id of ["di-saved-check", "di-saved-pom", "di-saved-json", "di-saved-csv", "di-saved-clear"]) {
      const button = $(id);
      if (!button) continue;
      if (id === "di-saved-pom") {
        button.disabled = !hasTestable || state.savedBusy;
        button.title = hasTestable
          ? "Download a Playwright page-object snippet from saved locators"
          : "Save a testable CSS, XPath or Playwright locator first";
      } else {
        button.disabled = state.saved.length === 0 || state.savedBusy;
      }
    }
    const importButton = $("di-saved-import");
    if (importButton) importButton.disabled = state.savedBusy;
    const filterInput = $("di-saved-filter");
    filterInput.hidden = state.saved.length === 0;
    if (filterInput.value !== state.savedFilter) filterInput.value = state.savedFilter;
    const entries = state.saved.filter(matchesSavedFilter);
    if (!entries.length && state.saved.length) {
      list.appendChild(el("div", "rows-empty", "No saved locators match the filter."));
    }
    for (const entry of entries) {
      const visibleIndex = entries.indexOf(entry);
      const row = el("div", "loc-row saved-row");
      const main = el("div", "loc-main");

      const name = document.createElement("input");
      name.type = "text";
      name.className = "saved-name";
      name.value = entry.name || "";
      name.title = "Saved locator name";
      name.setAttribute("aria-label", "Saved locator name");
      name.disabled = state.savedBusy;
      name.addEventListener("change", () => {
        entry.name = name.value.trim() || "Untitled locator";
        name.value = entry.name;
        persistSaved();
      });
      name.addEventListener("keydown", (event) => {
        if (event.key === "Enter") name.blur();
      });
      main.appendChild(name);

      const shownValue = savedDisplayValue(entry);
      const code = el("code", "loc-value", shownValue);
      code.title = shownValue;
      main.appendChild(code);
      if (entry.url) {
        const url = el("div", "saved-url", entry.url);
        url.title = entry.url;
        main.appendChild(url);
      }
      if (entry.error) main.appendChild(el("div", "heal-note bad", entry.error));

      const rowMeta = el("div", "loc-meta");
      const labelText = entry.label || entry.type;
      rowMeta.appendChild(el("span", "pill", labelText));
      if (typeof entry.count === "number") {
        rowMeta.appendChild(el("span", "pill count " + countTone(entry.count), countText(entry.count)));
      }
      if (entry.scope && String(entry.scope).toLowerCase() !== String(labelText).toLowerCase()) {
        rowMeta.appendChild(el("span", "pill", entry.scope));
      }
      main.appendChild(rowMeta);
      row.appendChild(main);

      const actions = el("div", "loc-actions");
      const target = savedTestTarget(entry);
      if (target && entry.error) {
        const fix = iconButton("fix", "Fix saved locator with the repair engine", () => fixSavedEntry(entry));
        fix.disabled = state.savedBusy;
        actions.appendChild(fix);
      }
      if (target) {
        const test = iconButton("test", "Test & highlight", () => testSavedEntry(entry));
        test.disabled = state.savedBusy;
        actions.appendChild(test);
        const edit = iconButton("edit", "Edit in tester", () => fillTester({
          key: entry.key, scope: entry.scope, type: entry.type,
          testType: target.type, testValue: target.value,
          value: entry.value, raw: target.value, count: entry.count
        }));
        edit.disabled = state.savedBusy;
        actions.appendChild(edit);
      }
      actions.appendChild(iconButton("copy", "Copy locator", () => copyText(savedDisplayValue(entry), "Copied saved locator")));
      const up = iconButton("up", "Move up", () => moveSaved(entry, -1));
      up.disabled = state.savedBusy || visibleIndex === 0;
      actions.appendChild(up);
      const down = iconButton("down", "Move down", () => moveSaved(entry, 1));
      down.disabled = state.savedBusy || visibleIndex === entries.length - 1;
      actions.appendChild(down);
      const trash = iconButton("trash", "Delete saved locator", () => {
        state.saved = state.saved.filter((item) => item.id !== entry.id);
        persistSaved();
        renderSaved();
        refreshSaveButtons();
        setStatus("Deleted saved locator.");
        toast("Deleted saved locator");
      });
      trash.disabled = state.savedBusy;
      actions.appendChild(trash);
      row.appendChild(actions);
      list.appendChild(row);
    }
  };

  const pageKey = (value) => {
    try {
      const url = new URL(value);
      return url.origin + url.pathname + url.search + url.hash;
    } catch (_) {
      return String(value || "");
    }
  };

  const currentPageUrl = async () => {
    if (api && api.tabs && api.tabs.get) {
      const tabId = await resolveTabId(true);
      if (tabId != null) {
        try {
          const tab = await api.tabs.get(tabId);
          if (tab && tab.url && !/^chrome-extension:\/\//i.test(tab.url)) return tab.url;
        } catch (_) { /* fall through */ }
      }
    }
    return state.payloadTopUrl || (state.payload && state.payload.url ? state.payload.url : "");
  };

  const samePage = (left, right) => !left || !right || pageKey(left) === pageKey(right);

  const savedTestTarget = (entry) => {
    if (!entry) return null;
    const type = entry.testType || (["css", "xpath", "playwright"].includes(entry.type) ? entry.type : null);
    const value = entry.testValue || entry.value;
    if (!type || !value) return null;
    return { type, value };
  };

  const testSavedEntry = async (entry) => {
    const target = savedTestTarget(entry);
    if (!target) return toast("Saved snippet is not a testable locator", "bad");
    const pageUrl = await currentPageUrl();
    if (!samePage(entry.url, pageUrl)) {
      setStatus("Saved locator belongs to another page", "warn");
      return toast("Saved locator belongs to another page: " + entry.url, "bad");
    }
    const response = await testRow({
      key: entry.key,
      scope: entry.scope,
      type: entry.type,
      testType: target.type,
      testValue: target.value,
      value: entry.value,
      count: entry.count
    }, null);
    if (!response) return;
    entry.count = typeof response.count === "number" ? response.count : 0;
    entry.error = response.ok ? "" : (response.error || "No match");
    persistSaved();
    renderSaved();
    refreshSaveButtons();
  };

  const fixSavedEntry = async (entry) => {
    if (!entry || state.savedBusy) return;
    const target = savedTestTarget(entry);
    if (!target) return toast("Saved snippet is not a testable locator", "bad");
    state.savedBusy = true;
    renderSaved();
    setStatus("Fixing saved locator…");
    const revision = state.payloadSeq;
    const tab = state.tabId;
    const stale = () => revision !== state.payloadSeq || tab !== state.tabId;
    try {
      const pageUrl = await currentPageUrl();
      if (stale()) return;
      if (!samePage(entry.url, pageUrl)) {
        setStatus("Fix refused: saved locator belongs to another page", "warn");
        return toast("Saved locator belongs to another page: " + entry.url, "bad");
      }
      const repair = await repairSelector(target.value);
      if (!samePage(pageUrl, await currentPageUrl()) || stale()) {
        setStatus("Fix stopped: the page changed.", "warn");
        return toast("Fix stopped: the page changed.", "warn");
      }
      if (!repair || !repair.ok || !repair.fixed) {
        const message = (repair && repair.error) || "No matching element found";
        const live = state.saved.find((item) => item.id === entry.id);
        if (!live) {
          setStatus("Fix aborted: saved locator was removed", "warn");
          return toast("Saved locator was removed", "bad");
        }
        live.error = message;
        persistSaved();
        toast("Fix failed: " + message, "bad");
        setStatus("Fix failed", "bad");
        return;
      }
      const { verified, verifyError } = await verifyProposal(repair);
      if (!samePage(pageUrl, await currentPageUrl()) || stale()) {
        setStatus("Fix stopped: the page changed.", "warn");
        return toast("Fix stopped: the page changed.", "warn");
      }
      const live = state.saved.find((item) => item.id === entry.id);
      if (!live) {
        setStatus("Fix aborted: saved locator was removed", "warn");
        return toast("Saved locator was removed", "bad");
      }
      if (!verified) {
        live.error = verifyError ? "No unique fix verified: " + verifyError : "No candidate fix was unique.";
        persistSaved();
        renderSaved();
        toast("Fix failed: no unique replacement", "bad");
        setStatus("Fix failed", "bad");
        return;
      }
      live.type = verified.type;
      live.testType = verified.type;
      live.testValue = verified.value;
      live.value = verified.type === "playwright"
        ? convertPlaywright(verified.value, state.settings.lang, state.settings.await)
        : verified.value;
      live.label = "";
      live.scope = verified.type === "css" ? "CSS" : verified.type === "xpath" ? "XPath" : "Playwright";
      const nextKey = verified.type + "::" + verified.value;
      const keyTaken = state.saved.some((item) => item.id !== live.id && item.key === nextKey);
      if (!keyTaken) live.key = nextKey;
      live.count = 1;
      live.error = "";
      persistSaved();
      refreshSaveButtons();
      toast("Saved locator fixed", "ok");
      setStatus("Fixed saved locator · 1 match", "ok");
    } catch (error) {
      if (stale()) return;
      const live = state.saved.find((item) => item.id === entry.id);
      if (live) {
        live.error = friendlyError(error);
        persistSaved();
      }
      toast("Fix failed", "bad");
      setStatus("Fix failed", "bad");
    } finally {
      state.savedBusy = false;
      renderSaved();
    }
  };

  const checkSaved = async () => {
    if (!state.saved.length) return toast("No saved locators to check", "bad");
    setStatus("Checking saved locators…");
    state.savedBusy = true;
    const button = $("di-saved-check");
    button.disabled = true;
    renderSaved();
    let unique = 0;
    let many = 0;
    let broken = 0;
    let skipped = 0;
    let otherPage = 0;
    const list = state.saved;
    const pageUrl = await currentPageUrl();
    const before = new Map(list.map((entry) => [entry.id, { count: entry.count, error: entry.error }]));
    try {
      for (const entry of list) {
        const target = savedTestTarget(entry);
        if (!target) {
          entry.count = null;
          entry.error = "";
          skipped += 1;
          continue;
        }
        if (!samePage(entry.url, pageUrl)) {
          entry.count = null;
          entry.error = "";
          otherPage += 1;
          continue;
        }
        try {
          const response = await sendToTab({ type: "DI_TEST", locatorType: target.type, value: target.value, highlight: false });
          if (!response) throw new Error("No response from the page");
          entry.count = typeof response.count === "number" ? response.count : 0;
          entry.error = response.ok ? "" : (response.error || "No match");
        } catch (error) {
          entry.count = 0;
          entry.error = friendlyError(error);
        }
        if (entry.count === 1) unique += 1;
        else if (typeof entry.count === "number" && entry.count > 1) many += 1;
        else broken += 1;
        renderSaved();
      }
      const endPage = await currentPageUrl();
      if (!samePage(pageUrl, endPage)) {
        for (const live of state.saved) {
          const prev = before.get(live.id);
          if (!prev) continue;
          live.count = prev.count;
          live.error = prev.error;
        }
        persistSaved();
        renderSaved();
        setStatus("Saved check stopped: the page changed.", "warn");
        toast("Saved check stopped: the page changed.", "warn");
        return;
      }
      if (state.saved === list) {
        persistSaved();
      } else {
        const current = new Map(state.saved.map((entry) => [entry.id, entry]));
        for (const entry of list) {
          const live = current.get(entry.id);
          if (!live) continue;
          live.count = entry.count;
          live.error = entry.error;
        }
        persistSaved();
      }
      const notes = [`${unique} unique`];
      if (many) notes.push(`${many} not unique`);
      if (broken) notes.push(`${broken} broken`);
      if (otherPage) notes.push(`${otherPage} other page`);
      if (skipped) notes.push(`${skipped} not testable`);
      const checked = list.length - skipped - otherPage;
      const scope = (skipped || otherPage) ? `${checked} of ${list.length}` : String(list.length);
      const message = `Checked ${scope} saved locator${list.length === 1 ? "" : "s"} · ${notes.join(" · ")}`;
      const attention = broken || many || (checked === 0 && list.length > 0);
      toast(message, broken ? "bad" : attention ? "warn" : "ok");
      setStatus(message, attention ? "warn" : "ok");
    } finally {
      state.savedBusy = false;
      button.disabled = false;
      renderSaved();
    }
  };

  const pomMethodName = (entry, used) => {
    const parts = String(entry.name || entry.type || "locator")
      .replace(/[^A-Za-z0-9]+/g, " ").trim().split(/\s+/).filter(Boolean);
    let name = parts.map((part, index) => {
      const lower = part.charAt(0).toLowerCase() + part.slice(1);
      return index === 0 ? lower : part.charAt(0).toUpperCase() + part.slice(1);
    }).join("");
    if (!name) name = "locator";
    if (/^[0-9]/.test(name)) name = "locator" + name;
    if (["constructor", "prototype", "__proto__", "hasOwnProperty", "toString", "valueOf", "then", "page"].includes(name)) {
      name = "locator" + name.charAt(0).toUpperCase() + name.slice(1);
    }
    let unique = name;
    let suffix = 2;
    while (used.has(unique)) {
      unique = name + suffix;
      suffix += 1;
    }
    used.add(unique);
    return unique;
  };

  const pomSource = () => {
    const entries = state.saved.map((entry) => ({ entry, target: savedTestTarget(entry) }))
      .filter((item) => item.target);
    const used = new Set();
    const methods = [];
    for (const { entry, target } of entries) {
      const name = pomMethodName(entry, used);
      let expression;
      if (target.type === "playwright") {
        const raw = String(target.value).replace(/^page\./, "");
        expression = "this.page." + raw;
      } else {
        expression = "this.page.locator(" + JSON.stringify(String(target.value)) + ")";
      }
      const note = [target.type, typeof entry.count === "number" ? entry.count + " match" + (entry.count === 1 ? "" : "es") : ""]
        .filter(Boolean).join(" · ");
      const label = String(entry.name || entry.type || "locator")
        .replace(/\*\//g, "* /")
        .replace(/[\r\n\u2028\u2029]+/g, " ")
        .trim() || "locator";
      methods.push(`  /** ${label}${note ? " — " + note : ""} */\n  ${name}() {\n    return ${expression};\n  }`);
    }
    const header = [
      "/**",
      " * Page locators generated by DOM Inspector from locally saved locators.",
      " * Review before committing; counts were captured when each locator was saved.",
      " */",
      "export class PageLocators {",
      "  constructor(page) {",
      "    this.page = page;",
      "  }",
      ""
    ];
    return header.concat(methods.flatMap((method) => [method, ""])).concat(["}"]).join("\n") + "\n";
  };

  const mergeSavedEntries = (incoming) => {
    const existing = new Set();
    for (const entry of state.saved) {
      if (entry.key) existing.add(entry.key);
      existing.add(entry.type + "::" + (entry.testValue || entry.value));
    }
    const added = [];
    for (const raw of incoming.slice(0, 500)) {
      if (!raw || typeof raw !== "object" || typeof raw.value !== "string" || !raw.value.trim()) continue;
      const type = typeof raw.type === "string" && raw.type ? raw.type : "css";
      const testType = ["css", "xpath", "playwright"].includes(raw.testType) ? raw.testType : null;
      const testValue = typeof raw.testValue === "string" && raw.testValue ? raw.testValue : null;
      if (Object.values(raw).some(field => typeof field === "string" && field.length > 8192)) {
        throw new Error("Imported fields must contain at most 8,192 characters.");
      }
      const canonical = type + "::" + (testValue || raw.value);
      const key = typeof raw.key === "string" && raw.key ? raw.key : canonical;
      if (existing.has(key) || existing.has(canonical)) continue;
      existing.add(key);
      existing.add(canonical);
      added.push({
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + "-" + added.length,
        key,
        name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : "Imported locator",
        scope: typeof raw.scope === "string" ? raw.scope : "Imported",
        type,
        value: raw.value,
        testType,
        testValue,
        count: typeof raw.count === "number" && Number.isFinite(raw.count) ? raw.count : null,
        label: typeof raw.label === "string" ? raw.label : "",
        url: typeof raw.url === "string" ? raw.url : "",
        savedAt: typeof raw.savedAt === "number" && Number.isFinite(raw.savedAt) ? raw.savedAt : Date.now()
      });
    }
    if (!added.length) {
      toast("No new saved locators to import", "bad");
      return 0;
    }
    state.saved = added.concat(state.saved);
    persistSaved();
    renderSaved();
    refreshSaveButtons();
    toast(`Imported ${added.length} saved locator${added.length === 1 ? "" : "s"}`, "ok");
    return added.length;
  };

  const parseCsv = (text) => {
    const rows = [];
    let row = [];
    let field = "";
    let quoted = false;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"' && text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else if (ch === '"') {
          quoted = false;
        } else {
          field += ch;
        }
        continue;
      }
      if (ch === '"') {
        quoted = true;
      } else if (ch === ",") {
        row.push(field);
        field = "";
      } else if (ch === "\n") {
        row.push(field);
        rows.push(row);
        row = [];
        field = "";
      } else if (ch !== "\r") {
        field += ch;
      }
    }
    if (field.length || row.length) {
      row.push(field);
      rows.push(row);
    }
    return rows.filter((cells) => cells.some((cell) => String(cell).trim()));
  };

  const importSavedCsvText = (text) => {
    const rows = parseCsv(text);
    if (rows.length < 2) return toast("CSV has no locator rows", "bad");
    const header = rows[0].map((cell) => String(cell).trim().toLowerCase());
    const index = (name) => header.indexOf(name);
    const hasHeader = index("value") !== -1;
    const at = (cells, name, fallback) => {
      const position = hasHeader ? index(name) : fallback;
      const value = position >= 0 && position < cells.length ? cells[position] : "";
      return /^'[=+\-@\t\r\n]/.test(value) ? value.slice(1) : value;
    };
    const entries = [];
    for (const cells of rows.slice(hasHeader ? 1 : 0)) {
      const value = at(cells, "value", 3);
      if (!value) continue;
      const countText = at(cells, "count", 6);
      const savedText = at(cells, "savedat", 8);
      const savedAt = /^\d+$/.test(savedText) ? Number(savedText) : Date.parse(savedText);
      entries.push({
        name: at(cells, "name", 0),
        scope: at(cells, "scope", 1),
        type: at(cells, "type", 2),
        value,
        testType: at(cells, "testtype", 4),
        testValue: at(cells, "testvalue", 5),
        count: /^\d+$/.test(String(countText).trim()) ? Number(countText) : null,
        url: at(cells, "url", 7),
        savedAt: Number.isFinite(savedAt) ? savedAt : Date.now()
      });
    }
    return mergeSavedEntries(entries);
  };

  const importSavedFile = async (file) => {
    if (!file || state.savedBusy) return;
    state.savedBusy = true;
    renderSaved();
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error("Choose a JSON or CSV file under 2 MiB.");
      const text = (await file.text()).replace(/^\uFEFF/, "");
      const isCsv = /\.csv$/i.test(file.name || "") || (!/^\s*[\[{]/.test(text) && text.includes(","));
      if (isCsv) importSavedCsvText(text);
      else {
        const parsed = JSON.parse(text);
        const incoming = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.saved) ? parsed.saved : null);
        if (!incoming) throw new Error("Expected a saved locator array or an exported JSON object.");
        mergeSavedEntries(incoming);
      }
    } catch (error) {
      toast("Import failed: " + (error.message || error), "bad");
    } finally {
      state.savedBusy = false;
      $("di-saved-import-file").value = "";
      renderSaved();
    }
  };

  const exportSavedPom = () => {
    const entries = state.saved.filter((entry) => savedTestTarget(entry));
    if (!entries.length) return toast("Save a testable locator first", "bad");
    if (entries.some(entry => {
      const target = savedTestTarget(entry);
      return target.type === "playwright" && !DIPanel.validPlaywrightLocator(String(target.value));
    })) return toast("Remove unsupported Playwright expressions before exporting a page object", "bad");
    const ok = download(`dom-inspector-page-locators-${stamp()}.js`, "text/javascript", pomSource());
    toast(ok ? "POM snippet exported" : "Download failed", ok ? "ok" : "bad");
  };

  const exportSavedJson = () => {
    if (!state.saved.length) return toast("No saved locators yet", "bad");
    const ok = download(`dom-inspector-saved-${stamp()}.json`, "application/json",
      JSON.stringify({ extension: "DOM Inspector", exportedAt: new Date().toISOString(), saved: state.saved }, null, 2));
    toast(ok ? "Saved locators exported" : "Download failed", ok ? "ok" : "bad");
  };

  const csvCell = (value) => {
    let text = String(value == null ? "" : value);
    if (/^[=+\-@\t\r\n]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  };

  const exportSavedCsv = () => {
    if (!state.saved.length) return toast("No saved locators yet", "bad");
    const header = ["name", "scope", "type", "value", "testType", "testValue", "count", "url", "savedAt"];
    const lines = [header.join(",")];
    for (const entry of state.saved) {
      lines.push([
        entry.name, entry.scope, entry.type, entry.value, entry.testType,
        entry.testValue, entry.count, entry.url,
        entry.savedAt ? new Date(entry.savedAt).toISOString() : ""
      ].map(csvCell).join(","));
    }
    const ok = download(`dom-inspector-saved-${stamp()}.csv`, "text/csv", lines.join("\r\n"));
    toast(ok ? "CSV exported" : "Download failed", ok ? "ok" : "bad");
  };

  const clearSaved = () => {
    if (!state.saved.length) return toast("No saved locators yet");
    if (!window.confirm(`Remove all ${state.saved.length} saved locator(s)?`)) return;
    state.saved = [];
    persistSaved();
    renderSaved();
    refreshSaveButtons();
    setStatus("Saved locators cleared.");
    toast("Saved locators cleared");
  };

  const exportAll = () => {
    if (!state.payload) return toast("Pick an element first", "bad");
    const ok = download(`dom-inspector-${stamp()}.json`, "application/json", JSON.stringify(snapshot(), null, 2));
    toast(ok ? "Locators exported as JSON" : "Download failed", ok ? "ok" : "bad");
  };

  /* ---------------------------------------------------------------- */
  /* Driver template                                                  */
  /* ---------------------------------------------------------------- */

  const escapeForQuote = (value, quote) => {
    const text = String(value);
    if (quote === '"') return JSON.stringify(text).slice(1, -1);
    const escaped = text
      .replace(/\\/g, "\\\\")
      .replace(/\n/g, "\\n")
      .replace(/\r/g, "\\r")
      .replace(/\t/g, "\\t");
    if (quote === "'") return escaped.replace(/'/g, "\\'");
    if (quote === "`") return escaped.replace(/`/g, "\\`").replace(/\$\{/g, "\\${");
    return text;
  };

  const applyDriverTemplate = (template, values) => {
    let out = "";
    let quote = null;
    let i = 0;
    while (i < template.length) {
      const rest = template.slice(i);
      const placeholder = rest.match(/^(?:\{selector\}|xpathvalue|cssvalue)/i);
      if (placeholder) {
        const token = placeholder[0].toLowerCase();
        const key = token === "xpathvalue" ? "xpath" : token === "cssvalue" ? "css" : "selector";
        const value = values[key];
        if (!value) return "";
        out += escapeForQuote(value, quote);
        i += placeholder[0].length;
        continue;
      }
      const ch = template[i];
      if (quote) {
        if (ch === "\\") {
          out += ch + (template[i + 1] || "");
          i += 2;
          continue;
        }
        if (ch === quote) quote = null;
      } else if (ch === "'" || ch === '"' || ch === "`") {
        quote = ch;
      }
      out += ch;
      i += 1;
    }
    return out;
  };

  const renderDriver = () => {
    const base = state.settings.driverBase === "xpath" ? "xpath" : "css";
    const payload = state.payload || {};
    const css = payload.css && payload.css.best ? payload.css.best.selector : "";
    const xpath = payload.xpath && payload.xpath.best ? payload.xpath.best.xpath : "";
    const value = base === "xpath" ? xpath : css;
    const template = state.settings.driver || "";
    const output = template && (css || xpath)
      ? applyDriverTemplate(template, { selector: value, css, xpath })
      : "";
    $("di-driver-output").textContent = output || "Pick an element and enter a template.";
    $("di-driver-copy").disabled = !output;
    $("di-driver-base").value = base;
    if ($("di-driver-template").value !== template) $("di-driver-template").value = template;
  };

  /* ---------------------------------------------------------------- */
  /* Picker and validation                                            */
  /* ---------------------------------------------------------------- */

  const updatePickerUi = () => {
    const pick = $("di-pick");
    if (!pick) return;
    pick.textContent = state.picking ? "Picking…" : "Pick element";
    pick.setAttribute("aria-pressed", state.picking ? "true" : "false");
  };

  const startPicker = async () => {
    try {
      await sendToTab({ type: "DI_START", continuous: !!state.settings.continuous });
      state.pickMode = "element";
      state.picking = true;
      state.contentAvailable = true;
      setHint("");
      updatePickerUi();
      setStatus(
        state.settings.continuous
          ? "Picking continuously — click elements, Esc or Stop to finish."
          : "Picking — click an element. Esc or Stop to cancel."
      );
    } catch (error) {
      const message = friendlyError(error);
      setStatus(message, "bad");
      setHint(message);
      toast(message, "bad");
    }
  };

  const stopPicker = async () => {
    try {
      await sendToTab({ type: "DI_STOP" });
    } catch (_) { /* no content script */ }
    state.picking = false;
    updatePickerUi();
    setStatus("Picker stopped.");
  };

  // A watch reads the existing tester scope. Keep only numeric observations
  // in this panel and never queue a second sample behind a slow page.
  let watch = null;
  const stopWatch = (message = "") => {
    if (watch) {
      clearTimeout(watch.timer);
      clearTimeout(watch.deadline);
      watch = null;
    }
    $("di-watch").setAttribute("aria-pressed", "false");
    $("di-watch").textContent = "Watch for 15 seconds";
    $("di-watch-result").textContent = message;
  };
  const toggleWatch = () => {
    if (watch) return stopWatch("Stopped. " + watch.summary);
    const value = $("di-input").value.trim();
    if (!value) return stopWatch("Enter a locator first.");
    const request = { type: "DI_TEST", locatorType: $("di-type").value, value,
      aggregateFrames: $("di-all-frames").checked, highlight: false, diagnostics: true };
    const run = watch = { summary: "Waiting for the first sample." };
    $("di-watch").setAttribute("aria-pressed", "true");
    $("di-watch").textContent = "Stop watching";
    $("di-watch-result").textContent = run.summary;
    const finish = () => stopWatch("Finished. " + run.summary);
    run.deadline = setTimeout(finish, 15000);
    let low = Infinity, high = 0, peakVisible = 0, unknown = false;
    let samples = 0, changes = 0, previousCount = null;
    const sample = async () => {
      try {
        const result = await sendToTab(request);
        if (watch !== run) return;
        if (!result || (!result.ok && !noMatches(result))) return stopWatch(result?.error || "No page response.");
        if (previousCount !== null && previousCount !== result.count) changes++;
        previousCount = result.count;
        samples++;
        low = Math.min(low, result.count);
        high = Math.max(high, result.count);
        if (result.count && result.visible == null) unknown = true;
        peakVisible = Math.max(peakVisible, result.visible || 0);
        const visible = result.count ? result.visible ?? "unknown" : 0;
        const summary = `Now ${result.count} match${result.count === 1 ? "" : "es"}, ${visible} visible. Range ${low}–${high}. Peak visible ${unknown ? "unknown" : peakVisible}. ${samples} sample${samples === 1 ? "" : "s"}; ${changes} count change${changes === 1 ? "" : "s"}.`;
        if (summary !== run.summary) $("di-watch-result").textContent = run.summary = summary;
        run.timer = setTimeout(sample, 500);
      } catch (error) {
        if (watch === run) stopWatch(friendlyError(error));
      }
    };
    sample();
  };
  let scrollIndex = 0;
  const resetNavigation = () => {
    stopWatch();
    scrollIndex = 0;
    $("di-match-nav").hidden = true;
  };
  const clearHighlights = async () => {
    resetNavigation();
    const sequence = ++state.liveSeq;
    try {
      await sendToTab({ type: "DI_CLEAR" });
      if (sequence !== state.liveSeq) return;
      showResult("Highlights cleared.");
    } catch (error) {
      if (sequence !== state.liveSeq) return;
      showResult(friendlyError(error), "bad");
    }
  };

  const scheduleLiveTest = () => {
    resetNavigation();
    invalidateHighlights();
    $("di-advice").textContent = "";
    if (state.liveTimer) clearTimeout(state.liveTimer);
    const input = $("di-input");
    const badge = $("di-live-badge");
    const value = input.value.trim();
    if (!value) {
      badge.hidden = true;
      state.liveSeq += 1;
      return;
    }
    state.liveSeq += 1;
    state.liveTimer = setTimeout(() => runLiveTest(value), 420);
  };

  const runLiveTest = async (value) => {
    const sequence = ++state.liveSeq;
    const type = $("di-type").value;
    const badge = $("di-live-badge");
    badge.hidden = false;
    badge.className = "pill live";
    badge.textContent = "checking…";
    try {
      const response = await sendToTab({ type: "DI_TEST", locatorType: type, value, highlight: false, aggregateFrames: $("di-all-frames").checked });
      if (sequence !== state.liveSeq) return;
      if (!response) throw new Error("No response from the page.");
      badge.className = "pill live " + (response.ok ? "ok" : "bad");
      badge.textContent = response.ok ? `${response.type} · ${response.count}` : response.error === "No elements matched" ? "0 matches" : "invalid";
      badge.title = response.ok
        ? `${response.count} match${response.count === 1 ? "" : "es"}`
        : response.error || "Invalid locator";
    } catch (error) {
      if (sequence !== state.liveSeq) return;
      badge.className = "pill live bad";
      badge.textContent = "no page";
      badge.title = friendlyError(error);
    }
  };

  const testInput = async (direction = 0) => {
    const navButtons = [$("di-prev-match"), $("di-next-match")];
    if (direction && navButtons[0].disabled) return;
    if (!direction) resetNavigation();
    const value = $("di-input").value.trim();
    if (!value) {
      showResult("Enter a locator first.", "bad");
      $("di-input").focus();
      return;
    }
    if (state.liveTimer) clearTimeout(state.liveTimer);
    const sequence = ++state.liveSeq;
    const type = $("di-type").value;
    const selectionSeq = state.payloadSeq;
    const pickId = state.payload && state.payload.pickId;
    try {
      const request = { type: "DI_TEST", locatorType: type, value, highlight: true, diagnostics: true, pickId };
      request.aggregateFrames = $("di-all-frames").checked;
      if (direction) {
        request.matchIndex = scrollIndex + direction;
        for (const button of navButtons) button.disabled = true;
      }
      const response = await sendToTab(request);
      if (sequence !== state.liveSeq || selectionSeq !== state.payloadSeq) return;
      if (!response) throw new Error("No response from the page.");
      // A broader tester scope must not rewrite the picked root's badges.
      const aggregate = request.aggregateFrames && response.type !== "playwright";
      for (const row of aggregate ? [] : allRows()) {
        if (row.testValue === value && row.testType === response.type) {
          if (typeof response.count === "number") {
            setRowCount(row, response.error && !noMatches(response) ? null : response.count);
          }
          if (response.count !== 1 || selectionWarning(response)) {
            const node = state.countNodes.get(row.key);
            disqualifyRecommendation(row, node && node.badge);
          }
        }
      }
      const tone = selectionWarning(response) ? "warn" : response.ok ? (response.count === 1 ? "ok" : "warn") : "bad";
      const identity = selectionMessage(response);
      const scope = aggregate ? " · same-origin scope · " + (response.documents || 0) + " matching documents"
        : response.inFrame ? " · " + response.documents + " frame" + (response.documents === 1 ? "" : "s") : "";
      scrollIndex = response.matchIndex ?? 0;
      $("di-match-nav").hidden = !response.ok || response.count < 2;
      const position = response.matchIndex != null ? " · selected match " + (scrollIndex + 1) + " of " + response.count
        : response.count > 500 ? " · first 500" : "";
      const visible = response.visible == null ? "" : " · " + response.visible + " visible";
      const message = (response.ok
        ? `Valid ${String(response.type || "").toUpperCase()}: ${response.count} match${response.count === 1 ? "" : "es"} · highlighted${position}${scope}${visible}`
        : noMatches(response) ? "0 matches in the current page" : `Invalid ${String(response.type || "").toUpperCase()} locator: ${response.error || "invalid locator"}`)
        + (identity ? " · " + identity : "");
      showResult(message, tone);
      setStatus(message, tone);
      const badge = $("di-live-badge");
      badge.hidden = false;
      badge.className = "pill live " + tone;
      badge.textContent = response.ok ? `${response.type} · ${response.count}` : noMatches(response) ? "0 matches" : "invalid";
    } catch (error) {
      if (sequence !== state.liveSeq || selectionSeq !== state.payloadSeq) return;
      const message = friendlyError(error);
      showResult(message, "bad");
      setStatus(message, "bad");
    } finally {
      if (direction) for (const button of navButtons) button.disabled = false;
    }
  };

  const fixInput = async () => {
    resetNavigation();
    const input = $("di-input");
    const value = input.value.trim();
    if (!value) {
      showResult("Enter a locator to fix first.", "bad");
      input.focus();
      return;
    }
    if (state.liveTimer) {
      clearTimeout(state.liveTimer);
      state.liveTimer = null;
    }
    const sequence = ++state.liveSeq;
    const revision = state.payloadSeq;
    const current = () => sequence === state.liveSeq && revision === state.payloadSeq;
    const button = $("di-fix");
    button.disabled = true;
    showResult("Finding a stable fix…");
    setStatus("Repairing locator…");
    try {
      const response = await sendToTab({ type: "DI_FIX", value });
      if (!current()) return;
      if (!response || !response.ok || !response.fixed) {
        const message = response && response.error ? response.error : "No matching element found";
        showResult("Could not fix: " + message, "bad");
        setStatus("Fix failed", "bad");
        return;
      }
      const { verified, verifyError } = await verifyProposal(response);
      if (!current()) return;
      if (!verified) {
        showResult(verifyError || "No unique fix verified for the proposed element. Review matches before replacing.", "warn");
        setStatus("Fix needs review", "warn");
        return;
      }
      input.value = verified.value;
      const type = verified.type;
      $("di-type").value = ["css", "xpath", "playwright"].includes(type) ? type : "auto";
      const label = String(type).toUpperCase();
      if (response.repaired === false && verified.value === value) {
        showResult(`Already valid ${label}: ${verified.value}`, "ok");
        setStatus("Locator is already valid", "ok");
      } else {
        showResult(`Fixed ${label}: ${verified.value}`, "ok");
        setStatus("Fixed locator", "ok");
      }
      await testInput();
    } catch (error) {
      if (!current()) return;
      const message = friendlyError(error);
      showResult("Fix failed: " + message, "bad");
      setStatus("Fix failed", "bad");
    } finally {
      button.disabled = false;
    }
  };

  /* ---------------------------------------------------------------- */
  /* Page actions                                                     */
  /* ---------------------------------------------------------------- */

  const actionButtons = ["di-click", "di-hover", "di-type-action"];
  const setActionBusy = (busy) => {
    state.actionBusy = busy;
    for (const id of actionButtons) {
      const button = $(id);
      if (button) button.disabled = busy;
    }
  };

  const runAction = async (kind) => {
    if (state.actionBusy) return;
    const value = $("di-input").value.trim();
    if (!value) return toast("Enter a locator first", "bad");
    if (!api || !api.scripting || !api.scripting.executeScript) {
      return toast("Scripting API unavailable in this context", "bad");
    }
    if (typeof pageAction !== "function") return toast("Action runner failed to load", "bad");
    const text = $("di-type-text").value;
    if (kind === "type" && !text) {
      $("di-type-text").focus();
      return toast("Enter text to type first", "bad");
    }
    const type = $("di-type").value;
    const revision = state.payloadSeq;
    const originalTab = state.tabId;
    const testId = preferences.testId();
    let switched = false;
    let authorize;
    let submitted = false;
    const unknown = () => {
      if (current()) showResult("Action outcome unknown. Check the page before retrying.", "warn");
      else toast("Previous action outcome unknown. Check the original page before retrying.", "warn");
      if (current()) setStatus("Action outcome unknown", "warn");
    };
    const onFocus = () => { switched = true; };
    const onActivation = ({ windowId }) => {
      if (panelWindowId == null || windowId === panelWindowId) switched = true;
    };
    const current = () => state.payloadSeq === revision && state.tabId === originalTab &&
      $("di-input").value.trim() === value && $("di-type").value === type &&
      (kind !== "type" || $("di-type-text").value === text) && preferences.testId() === testId;
    const refuse = (message) => {
      showResult(message, "warn");
      setStatus("Action did not run", "warn");
    };
    const changed = "Page, target or active window changed. Check the locator and retry.";
    setActionBusy(true);
    showResult("Running " + kind + "…");
    try {
      api.windows.onFocusChanged.addListener(onFocus);
      api.tabs.onActivated.addListener(onActivation);
      const tabId = await resolveTabId(true);
      if (!current()) return;
      if (tabId == null) return refuse("No active web page");
      const activeWindow = async () => {
        const win = await api.windows.getLastFocused();
        if (!win.focused || (panelWindowId != null && win.id !== panelWindowId)) return null;
        const [tab] = await api.tabs.query({ active: true, windowId: win.id });
        return tab?.id === tabId ? win.id : null;
      };
      const windowId = await activeWindow();
      if (!current()) return;
      if (switched || windowId == null) return refuse(changed);
      // Playwright starts at the page. CSS and XPath count each accessible
      // frame group once. Never send text to type to non-target documents.
      const isPlaywright = (type === "auto" ? detectType(value) : type) === "playwright";
      const token = crypto.randomUUID();
      const inject = (target, phase) => api.scripting.executeScript({
        target, func: pageAction,
        args: [kind, isPlaywright ? "playwright" : type, value, phase === true && kind === "type" ? text : "", phase, testId, token, null, phase === true]
      });
      const scope = { tabId, allFrames: !isPlaywright };
      const probe = await inject(scope, false);
      if (!current()) return;
      const count = (entries) => entries.reduce((sum, entry) => sum + entry.result.matched, 0);
      const incomplete = (entries) => !entries?.length || entries.some(entry =>
        !entry.documentId || !Number.isInteger(entry.result?.matched) ||
        (entry.result.error && entry.result.error !== "No elements matched"));
      if (isPlaywright && probe?.[0]?.result?.error?.startsWith("Unsupported action locator.")) {
        return refuse(probe[0].result.error);
      }
      if (incomplete(probe)) return refuse("Could not verify the locator in all responding documents. Check the locator or reload.");
      const total = count(probe);
      if (!total) {
        showResult("No elements matched — nothing to " + kind + ".", "bad");
        setStatus("No elements matched", "warn");
        return;
      }
      if (total !== 1) return refuse(`Locator matched ${total} elements. Refine it to one before acting.`);
      const hit = probe.find(entry => entry.result.matched === 1);
      if (hit.frameId !== 0 || hit.result.unverifiedFrame) {
        return refuse("Cannot verify the embedding chain of a cross-origin frame. Open the target page directly to act.");
      }
      // An isolated script in the pinned document requests permission once
      // it actually starts. Respond only to this attempt and this document.
      let requested = false;
      const approve = async () => {
        if (switched || !current()) return false;
        if (scope.allFrames) {
          const confirmation = await inject(scope, "confirm");
          if (incomplete(confirmation) || count(confirmation) !== 1 ||
              !confirmation.some(entry => entry.documentId === hit.documentId && entry.result.matched === 1)) return false;
        }
        return await activeWindow() === windowId && current() && !switched;
      };
      authorize = (message, sender, respond) => {
        if (message?.type !== "DI_AUTHORIZE_ACTION" || message.token !== token ||
            sender.tab?.id !== tabId || sender.frameId !== 0 ||
            sender.documentId !== hit.documentId || requested) return;
        requested = true;
        approve().then(approved => respond({ approved }), () => respond({ approved: false }));
        return true;
      };
      const focused = await activeWindow();
      if (!current()) return;
      if (switched || focused !== windowId) return refuse(changed);
      api.runtime.onMessage.addListener(authorize);
      submitted = true;
      const run = await inject({ tabId, documentIds: [hit.documentId] }, true);
      const result = run?.[0]?.result;
      if (!current() || typeof result?.performed !== "boolean") return unknown();
      if (!result.performed) {
        showResult(result.partial ? (result.error || "Action interrupted.") + " Check the page for effects." :
          result.error || `Matched ${result.matched} element(s), but the action did not run.`, "warn");
        setStatus(result.partial ? "Action interrupted" : "Action did not run", "warn");
        return;
      }
      const labels = { click: "Clicked", hover: "Hovered", type: "Typed into" };
      const label = labels[kind] || "Acted on";
      showResult(`${label} <${result.tag}> · ${result.matched} match${result.matched === 1 ? "" : "es"} · ${result.url}`, "ok");
      setStatus(`${label} <${result.tag}>`, "ok");
    } catch (error) {
      if (submitted) return unknown();
      if (!current()) return;
      const message = friendlyError(error);
      showResult("Action failed: " + message, "bad");
      setStatus("Action failed", "bad");
      toast(message, "bad");
    } finally {
      if (authorize) api.runtime.onMessage.removeListener(authorize);
      api.windows?.onFocusChanged?.removeListener(onFocus);
      api.tabs.onActivated.removeListener(onActivation);
      setActionBusy(false);
    }
  };

  /* ---------------------------------------------------------------- */
  /* Reference element / axes                                         */
  /* ---------------------------------------------------------------- */

  const referenceOf = () => state.reference || (state.payload && state.payload.reference) || null;

  const renderReference = () => {
    const ref = referenceOf();
    const chip = $("di-ref-chip");
    const clear = $("di-ref-clear");
    if (ref) {
      chip.hidden = false;
      chip.textContent = "ref: " + (ref.tag || "element") + (ref.id ? "#" + ref.id : "");
      chip.title = "Axes reference: " + (ref.tag || "element") + (ref.id ? "#" + ref.id : "") + (ref.text ? " · " + ref.text : "");
      clear.hidden = false;
    } else {
      chip.hidden = true;
      chip.textContent = "";
      clear.hidden = true;
    }
    const hint = $("di-axes-hint");
    if (hint) hint.hidden = !(ref && !(state.groups.axes || []).length);
  };

  const startReference = async () => {
    try {
      await sendToTab({ type: "DI_START", continuous: false, mode: "reference" });
      state.pickMode = "reference";
      state.picking = true;
      updatePickerUi();
      setStatus("Pick the reference element for axes XPath…");
    } catch (error) {
      const message = friendlyError(error);
      setStatus(message, "bad");
      toast(message, "bad");
    }
  };

  const clearReference = async () => {
    try {
      await sendToTab({ type: "DI_CLEAR_REFERENCE" });
    } catch (_) { /* no content script */ }
    state.reference = null;
    if (state.payload) {
      state.payload.reference = null;
      state.payload.axes = [];
    }
    renderAll();
    setStatus("Axes reference cleared.");
  };

  /* ---------------------------------------------------------------- */
  /* Batch selector healing                                           */
  /* ---------------------------------------------------------------- */

  const HEAL_LABELS = {
    pending: "pending",
    checking: "checking…",
    ok: "unique",
    many: "not unique",
    broken: "broken",
    fixed: "fixed",
    suggestion: "review suggestion",
    "fix-failed": "fix failed"
  };

  const HEAL_TONES = {
    ok: "ok",
    many: "warn",
    broken: "bad",
    fixed: "accent",
    suggestion: "warn",
    "fix-failed": "bad"
  };

  const healVerify = async (value, proposalId) => {
    const response = await sendToTab({ type: "DI_TEST", locatorType: "auto", value, highlight: false, aggregateFrames: true, proposalId });
    if (!response) throw new Error("No response from the page.");
    return response;
  };

  const verifyProposal = async (repair, allowSuggestion = false) => {
    const revision = state.payloadSeq;
    const tab = state.tabId;
    if (repair.ambiguous && !allowSuggestion) {
      return { verified: null, verifyError: "Multiple matches. Pick the intended element before replacing this locator." };
    }
    const locators = repair.locators || {};
    const candidates = new Set([repair.fixed, locators.css, locators.xpath, locators.playwright]);
    let verifyError = "";
    for (const value of candidates) {
      if (!value || !repair.proposalId) continue;
      const result = await healVerify(value, repair.proposalId);
      if (revision !== state.payloadSeq || tab !== state.tabId) return { verified: null, verifyError: "Selection or tab changed." };
      if (result.ok && result.count === 1 && result.sameProposal) {
        return { verified: { value, type: result.type || detectType(value) } };
      }
      if (result.count === 1) verifyError = "The proposed target changed or could not be confirmed.";
      else if (!verifyError && result.error) verifyError = result.error;
    }
    return { verified: null, verifyError };
  };

  const repairSelector = async (value) => {
    const revision = state.payloadSeq;
    const tab = state.tabId;
    const stale = () => revision !== state.payloadSeq || tab !== state.tabId;
    try {
      const response = await sendToTab({ type: "DI_FIX", value });
      if (response && typeof response === "object" &&
          !/repair unavailable/i.test(response.error || "")) {
        return response;
      }
    } catch (_) { /* fall back to direct scripting */ }
    if (stale()) throw new Error("Selection or tab changed.");
    if (!api || !api.scripting || !api.scripting.executeScript) {
      return { ok: false, error: "Scripting API unavailable in this context" };
    }
    const tabId = await resolveTabId(true);
    if (stale() || tabId !== tab) throw new Error("Selection or tab changed.");
    if (tabId == null) return { ok: false, error: "No active web page" };
    const repairFn = (selector) => {
      try {
        const DI = globalThis.DI;
        if (!DI || !DI.repair || typeof DI.repair.propose !== "function") {
          return { ok: false, error: "Repair engine unavailable" };
        }
        return DI.repair.propose(selector);
      } catch (error) {
        return { ok: false, error: String(error && error.message ? error.message : error) };
      }
    };
    const run = async () => {
      if (stale()) throw new Error("Selection or tab changed.");
      const results = await api.scripting.executeScript({
        target: { tabId, frameIds: [0] }, func: repairFn, args: [value]
      });
      const usable = (results || []).map((entry) => entry && entry.result).filter(Boolean);
      return usable.find((entry) => entry.ok) || usable[0] || null;
    };
    try {
      let result = await run();
      if (stale()) throw new Error("Selection or tab changed.");
      if ((!result || /repair engine unavailable/i.test(result.error || "")) && !state.repairInjected) {
        state.repairInjected = true;
        await api.scripting.executeScript({
          target: { tabId, frameIds: [0] },
          files: [
            "src/content/util.js",
            "src/content/css.js",
            "src/content/xpath.js",
            "src/content/playwright.js",
            "src/content/formats.js",
            "src/content/validate.js",
            "src/content/repair.js"
          ]
        });
        result = await run();
      }
      return result || { ok: false, error: "Repair engine unavailable" };
    } catch (error) {
      return { ok: false, error: friendlyError(error) };
    }
  };

  const healSummary = () => {
    const rows = state.healRows;
    if (!rows.length) return "0 results";
    const parts = [`${rows.length} selector${rows.length === 1 ? "" : "s"}`];
    const unique = rows.filter((row) => row.status === "ok").length;
    const many = rows.filter((row) => row.status === "many").length;
    const fixed = rows.filter((row) => row.status === "fixed").length;
    const suggestions = rows.filter((row) => row.status === "suggestion").length;
    if (suggestions) parts.push(`${suggestions} for review`);
    const broken = rows.filter((row) => row.status === "broken" || row.status === "fix-failed").length;
    if (unique) parts.push(`${unique} unique`);
    if (many) parts.push(`${many} not unique`);
    if (fixed) parts.push(`${fixed} fixed`);
    if (broken) parts.push(`${broken} broken`);
    return parts.join(" · ");
  };

  const useHealValue = (value, type) => {
    fillTester({
      key: "heal::" + value,
      scope: "Heal",
      type: type || detectType(value),
      testType: type || detectType(value),
      testValue: value,
      value,
      raw: value,
      count: null
    });
  };

  const syncHealButtons = () => {
    const busy = state.healBusy;
    const rows = state.healRows;
    const flagged = rows.some((row) => row.status === "broken" || row.status === "many" || row.status === "fix-failed");
    const input = $("di-heal-input");
    if (input) input.disabled = busy;
    const check = $("di-heal-check");
    if (check) check.disabled = busy || !(input && input.value.trim());
    const fix = $("di-heal-fix");
    if (fix) fix.disabled = busy || !flagged;
    for (const id of ["di-heal-copy", "di-heal-json", "di-heal-csv"]) {
      const button = $(id);
      if (button) button.disabled = busy || rows.length === 0;
    }
    const clear = $("di-heal-clear");
    if (clear) clear.disabled = !rows.length && !busy;
  };

  const renderHeal = () => {
    syncResetButton();
    const list = $("di-heal-results");
    const empty = $("di-heal-empty");
    const meta = $("di-heal-meta");
    if (!list) return;
    list.textContent = "";
    const rows = state.healRows;
    empty.hidden = rows.length > 0;
    meta.textContent = healSummary();
    syncHealButtons();

    for (const row of rows) {
      const node = el("div", "heal-row status-" + row.status);
      const head = el("div", "heal-head");
      head.appendChild(el("span", "heal-index", "#" + row.index));
      head.appendChild(el("span", "pill " + (HEAL_TONES[row.status] || ""), HEAL_LABELS[row.status] || row.status));
      if (typeof row.count === "number") {
        head.appendChild(el("span", "pill count " + countTone(row.count), countText(row.count)));
      }
      if (row.status === "fixed") {
        if (row.fixedType) head.appendChild(el("span", "pill accent", "fix · " + row.fixedType));
        if (row.score) head.appendChild(el("span", "pill", "score " + row.score));
      } else if (row.type) {
        head.appendChild(el("span", "pill", row.type));
      }
      const actions = el("div", "heal-actions");
      const source = row.fixed || row.original;
      const sourceType = row.fixed ? (row.fixedType || detectType(row.fixed)) : (row.type || detectType(row.original));
      actions.appendChild(iconButton("copy", row.fixed ? "Copy fixed locator" : "Copy locator", () =>
        copyText(source, row.fixed ? "Copied fixed locator" : "Copied locator")));
      actions.appendChild(iconButton("edit", "Use in tester", () => useHealValue(source, sourceType)));
      head.appendChild(actions);
      node.appendChild(head);
      node.appendChild(el("code", "heal-selector", row.original));
      if (row.error) node.appendChild(el("div", "heal-note bad", row.error));
      if (row.review) node.appendChild(el("div", "heal-note", row.review));
      if (row.fixed || row.suggestion) {
        const fix = el("div", "heal-fix");
        const candidate = row.fixed || row.suggestion;
        const label = row.suggestion ? "suggestion" : "fixed locator";
        fix.appendChild(el("code", "heal-selector", candidate));
        const fixActions = el("div", "heal-fix-actions");
        fixActions.appendChild(iconButton("copy", "Copy " + label, () => copyText(candidate, "Copied " + label)));
        fixActions.appendChild(iconButton("edit", row.suggestion ? "Review suggestion in tester" : "Use fix in tester", () => useHealValue(candidate, row.fixedType || detectType(candidate))));
        fix.appendChild(fixActions);
        node.appendChild(fix);
      }
      if (row.element) {
        const info = [row.element.tag || "element"];
        if (row.element.id) info.push("#" + row.element.id);
        if (row.element.text) info.push("· " + row.element.text);
        node.appendChild(el("div", "heal-note", "matched " + info.join(" ")));
      }
      list.appendChild(node);
    }
  };

  const checkAllHeal = async () => {
    const lines = globalThis.DIPanel.parseHealInput($("di-heal-input").value);
    if (!lines.length) return toast("Paste at least one selector", "bad");
    if (lines.length > 500) return toast("Check up to 500 locators at a time", "bad");
    const sequence = ++state.healSeq;
    state.healBusy = true;
    state.healRows = lines.map((line, index) => ({
      id: Date.now().toString(36) + "-" + index,
      index: index + 1,
      original: line,
      status: "pending",
      count: null,
      type: detectType(line),
      error: null,
      fixed: null,
      fixedType: null,
      score: null,
      element: null
    }));
    renderHeal();
    const pageUrl = await currentPageUrl();
    for (const row of state.healRows) {
      if (sequence !== state.healSeq) return;
      row.status = "checking";
      renderHeal();
      try {
        const response = await healVerify(row.original);
        row.type = response.type || detectType(row.original);
        row.count = typeof response.count === "number" ? response.count : 0;
        if (response.ok) {
          row.status = row.count === 1 ? "ok" : "many";
          row.error = row.count === 1 ? null : `Matches ${row.count} elements — not unique.`;
        } else {
          row.status = "broken";
          row.error = response.error || "No elements matched.";
        }
      } catch (error) {
        row.status = "broken";
        row.count = 0;
        row.error = friendlyError(error);
      }
      renderHeal();
    }
    if (sequence !== state.healSeq) return;
    const endPage = await currentPageUrl();
    if (sequence !== state.healSeq) return;
    if (!samePage(pageUrl, endPage)) {
      state.healRows = [];
      state.healBusy = false;
      renderHeal();
      setStatus("Batch check stopped: the page changed.", "warn");
      return;
    }
    state.healBusy = false;
    renderHeal();
    const broken = state.healRows.filter((row) => row.status === "broken").length;
    const many = state.healRows.filter((row) => row.status === "many").length;
    const notes = [];
    if (broken) notes.push(`${broken} broken`);
    if (many) notes.push(`${many} not unique`);
    setStatus(`Batch checked ${state.healRows.length} selector${state.healRows.length === 1 ? "" : "s"}${notes.length ? " · " + notes.join(" · ") : ""}.`, notes.length ? "warn" : "ok");
  };

  const fixBrokenHeal = async () => {
    const targets = state.healRows.filter((row) =>
      row.status === "broken" || row.status === "many" || row.status === "fix-failed"
    );
    if (!targets.length) return toast("No flagged selectors to fix", "bad");
    const sequence = state.healSeq;
    state.healBusy = true;
    renderHeal();
    const pageUrl = await currentPageUrl();
    for (const row of targets) {
      if (sequence !== state.healSeq) return;
      row.status = "checking";
      row.error = null;
      renderHeal();
      try {
        const repair = await repairSelector(row.original);
        if (sequence !== state.healSeq) return;
        if (!repair || !repair.ok) {
          row.status = "fix-failed";
          row.error = (repair && repair.error) || "No matching element found.";
          renderHeal();
          continue;
        }
        row.score = repair.score || null;
        row.element = repair.element || null;
        const { verified, verifyError } = await verifyProposal(repair, true);
        if (verified && (repair.ambiguous || row.count > 1)) {
          row.status = "suggestion";
          row.suggestion = verified.value;
          if (repair.ambiguous) row.count = repair.count;
          row.review = "First-match suggestion for an ambiguous locator. Verify the intended element before use.";
        } else if (verified) {
          row.fixed = verified.value;
          row.fixedType = verified.type;
          row.type = verified.type;
          row.count = 1;
          row.status = "fixed";
          row.error = null;
        } else {
          row.fixed = null;
          row.fixedType = null;
          row.status = "fix-failed";
          row.error = verifyError
            ? "No unique fix verified: " + verifyError
            : "No candidate fix was unique.";
        }
      } catch (error) {
        row.status = "fix-failed";
        row.error = friendlyError(error);
      }
      renderHeal();
    }
    if (sequence !== state.healSeq) return;
    const endPage = await currentPageUrl();
    if (sequence !== state.healSeq) return;
    if (!samePage(pageUrl, endPage)) {
      state.healRows = [];
      state.healBusy = false;
      renderHeal();
      setStatus("Healing stopped: the page changed.", "warn");
      return;
    }
    state.healBusy = false;
    renderHeal();
    const fixed = state.healRows.filter((row) => row.status === "fixed").length;
    const review = state.healRows.some(row => row.suggestion);
    setStatus(`Healed ${fixed} selector${fixed === 1 ? "" : "s"}.` + (review ? " Review ambiguous suggestions separately." : ""), fixed && !review ? "ok" : "warn");
  };

  const healReport = () => {
    const lines = ["DOM Inspector — batch selector report", "Page: " + ((state.payload && state.payload.url) || ""), ""];
    for (const row of state.healRows) {
      lines.push(`#${row.index} [${HEAL_LABELS[row.status] || row.status}] ${row.original}`);
      if (typeof row.count === "number") lines.push(`  matches: ${row.count}`);
      if (row.error) lines.push(`  note: ${row.error}`);
      if (row.review) lines.push(`  review: ${row.review}`);
      if (row.suggestion) lines.push(`  suggestion: ${row.suggestion}`);
      if (row.fixed) lines.push(`  fix (${row.fixedType || detectType(row.fixed)}): ${row.fixed}`);
    }
    return lines.join("\n").trim();
  };

  const healExportRows = () => state.healRows.map((row) => ({
    index: row.index,
    original: row.original,
    status: row.status,
    count: typeof row.count === "number" ? row.count : null,
    type: row.type || null,
    error: row.error || null,
    fixed: row.fixed || null,
    fixedType: row.fixedType || null,
    review: row.review || null,
    suggestion: row.suggestion || null,
    score: row.score || null,
    element: row.element || null
  }));

  const exportHealJson = () => {
    if (!state.healRows.length) return toast("Check selectors first", "bad");
    const ok = download(`dom-inspector-healing-${stamp()}.json`, "application/json",
      JSON.stringify({ extension: "DOM Inspector", exportedAt: new Date().toISOString(), page: state.payload ? state.payload.url : null, results: healExportRows() }, null, 2));
    toast(ok ? "Healing report exported" : "Download failed", ok ? "ok" : "bad");
  };

  const exportHealCsv = () => {
    if (!state.healRows.length) return toast("Check selectors first", "bad");
    const header = ["index", "original", "status", "count", "type", "error", "fixed", "fixedType", "score", "elementTag", "elementId", "review", "suggestion"];
    const lines = [header.join(",")];
    for (const row of healExportRows()) {
      lines.push([
        row.index, row.original, row.status, row.count, row.type,
        row.error, row.fixed, row.fixedType, row.score,
        row.element ? row.element.tag : "", row.element ? row.element.id : "", row.review, row.suggestion
      ].map(csvCell).join(","));
    }
    const ok = download(`dom-inspector-healing-${stamp()}.csv`, "text/csv", lines.join("\r\n"));
    toast(ok ? "Healing CSV exported" : "Download failed", ok ? "ok" : "bad");
  };

  const clearHeal = () => {
    state.healSeq += 1;
    state.healBusy = false;
    state.healRows = [];
    state.settings.healText = "";
    $("di-heal-input").value = "";
    persistSettings();
    renderHeal();
    setStatus("Healing results cleared.");
  };

  /* ---------------------------------------------------------------- */
  /* Render all                                                       */
  /* ---------------------------------------------------------------- */

  let preferences, maintenance, autocomplete, studio;
  const renderAll = () => {
    preferences?.render(state.payload);
    state.countNodes = new Map();
    state.groups = buildGroups(state.payload);
    renderInfo();
    for (const group of GROUPS) renderGroup(group);
    renderDiff();
    renderDriver();
    renderHeal();
    renderReference();
    renderSaved();
    refreshSaveButtons();
    refreshStats();
    syncToolbarCopy();
    updatePickerUi();
    applyCollapsedState();
    syncExpandLabel();
    queueAutoCounts();
  };

  const queueAutoCounts = () => {
    const sequence = state.payloadSeq;
    const pending = (state.groups.xpath || []).filter((row) =>
      row.autoCount && typeof row.count !== "number" && row.testType && row.testValue
    );
    for (const row of pending.slice(0, 3)) {
      if (state.autoCounted.has(row.key)) continue;
      state.autoCounted.add(row.key);
      sendToTab({ type: "DI_TEST", locatorType: row.testType, value: row.testValue, highlight: false })
        .then((response) => {
          if (sequence !== state.payloadSeq) return;
          if (response && typeof response.count === "number") {
            row.count = response.count;
            const node = state.countNodes.get(row.key);
            if (node) updateCountBadge(node.badge, response.count);
            refreshRowVisibility(row.key);
            refreshStats();
            renderDiff();
          }
        })
        .catch(() => { /* content script unavailable */ });
    }
  };

  const ensureExpanded = (id) => {
    const card = $(id);
    if (!card || (!card.classList.contains("collapsed") && !state.settings.collapsed[id])) return;
    state.settings.collapsed[id] = false;
    card.classList.remove("collapsed");
    const toggle = card.querySelector(".section-toggle");
    if (toggle) toggle.setAttribute("aria-expanded", "true");
    syncBulkLabelAfterToggle();
    persistSettings();
  };

  const applyCollapsedState = () => {
    for (const id of EXTRA_CARDS) {
      const card = $(id);
      if (!card) continue;
      const collapsed = !!state.settings.collapsed[id];
      card.classList.toggle("collapsed", collapsed);
      const toggle = card.querySelector(".section-toggle");
      if (toggle) toggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
    }
  };

  const syncExpandLabel = () => {
    const anyCollapsed = SECTION_CARDS.some((id) => state.settings.collapsed[id]);
    const button = $("di-expand");
    if (button) button.textContent = anyCollapsed ? "Expand all" : "Collapse all";
  };

  const syncBulkLabelAfterToggle = () => {
    const states = SECTION_CARDS.map((id) => !!state.settings.collapsed[id]);
    if (states.every(Boolean) || states.every((collapsed) => !collapsed)) syncExpandLabel();
  };

  const applySettings = () => {
    $("di-lang").value = state.settings.lang;
    $("di-await").checked = !!state.settings.await;
    $("di-await").disabled = state.settings.lang !== "js";
    $("di-unique").checked = !!state.settings.unique;
    $("di-continuous").checked = !!state.settings.continuous;
    $("di-strategy").value = state.settings.strategy;
    $("di-driver-base").value = state.settings.driverBase;
    $("di-driver-template").value = state.settings.driver;
    if ($("di-heal-input").value !== (state.settings.healText || "")) {
      $("di-heal-input").value = state.settings.healText || "";
    }
    syncExpandLabel();
  };

  const resetSettings = async () => {
    if (state.resetBusy) return;
    if (state.savedBusy || state.healBusy) {
      return toast("Wait for the current check to finish", "bad");
    }
    state.resetBusy = true;
    syncResetButton();
    const preferenceReset = preferences.reset();
    const wasContinuous = state.settings.continuous;
    state.settings = Object.assign({}, DEFAULT_SETTINGS, { collapsed: {} });
    state.filter = "";
    state.previousPayload = null;
    state.autoCounted = new Set();
    state.savedFilter = "";
    if ($("di-saved-filter")) $("di-saved-filter").value = "";
    state.healRows = [];
    state.healSeq += 1;
    $("di-filter").value = "";
    clearTimeout(state.settingsTimer);
    state.settingsTimer = null;
    const settingsReset = writeStore(STORE_SETTINGS, state.settings);
    applySettings();
    renderAll();
    if (state.picking && wasContinuous && state.pickMode === "element") {
      sendToTab({ type: "DI_START", continuous: false }).catch(() => {});
    }
    const [{ saved, cleared }, settingsSaved] = await Promise.all([preferenceReset, settingsReset]);
    state.resetBusy = false;
    syncResetButton();
    const failures = [];
    if (!saved) failures.push("preferences could not be saved. History may still be enabled in other panels or after reopening");
    if (!settingsSaved) failures.push("panel settings may revert on reload");
    if (!cleared) failures.push("history cleanup failed. Restart Chrome to clear session entries");
    const message = failures.length ? "Reset incomplete — " + failures.join(". ") + "." : "Panel settings reset";
    const tone = failures.length ? "bad" : "ok";
    $("di-pref-status").textContent = message;
    setStatus(message, tone);
    toast(message, tone);
  };

  const clearTester = () => {
    invalidateHighlights();
    resetNavigation();
    $("di-fold-text").value = "";
    $("di-advice").textContent = "";
    clearTimeout(state.liveTimer);
    state.liveTimer = null;
    state.liveSeq += 1;
    $("di-input").value = "";
    $("di-type").value = "auto";
    $("di-type-text").value = "";
    $("di-live-badge").hidden = true;
    showResult("No locator tested on this page yet.");
  };

  const handlePayload = (payload, restored, senderTabId, senderTopUrl) => {
    if (!payload) return;
    disqualifiedRecommendations.clear();
    const previous = state.payload;
    const previousTab = state.payloadTabId;
    const previousTop = state.payloadTopUrl;
    const pageChanged = !restored && (
      (senderTabId != null && previousTab != null && senderTabId !== previousTab) ||
      (senderTopUrl && previousTop ? pageKey(senderTopUrl) !== pageKey(previousTop) : false) ||
      (!senderTopUrl && previous ? previous.url !== payload.url : false)
    );
    state.payload = payload;
    autocomplete.setSelection(payload);
    invalidateHighlights();
    resetNavigation();
    state.payloadSeq += 1;
    if (senderTabId != null) state.payloadTabId = senderTabId;
    if (senderTopUrl) state.payloadTopUrl = senderTopUrl;
    else if (!restored) state.payloadTopUrl = "";
    state.previousPayload = pageChanged ? null : (!restored && previous ? previous : null);
    state.autoCounted = new Set();
    if (!state.settings.continuous) state.picking = false;
    if (!restored) {
      if (preferences.keepHistory() && !payload.insights?.closed) recordHistory(payload);
      if (!payload.insights?.closed) maintenance.onSelection(payload);
    }
    if (pageChanged) {
      state.reference = null;
      state.repairInjected = false;
      clearTester();
    }
    if (pageChanged && (state.healRows.length || state.healBusy)) {
      state.healRows = [];
      state.healSeq += 1;
      state.healBusy = false;
      toast("Batch healing results cleared for the new page");
    }
    renderAll();
    const rows = allRows();
    const element = payload.element || {};
    const head = `${element.tag || "element"}${element.id ? "#" + element.id : ""}`;
    if (payload.insights?.closed) {
      setStatus("Closed shadow root — only the host " + head + " is accessible.", "warn");
    } else if (restored) {
      setStatus("Restored last picked element: " + head, "ok");
    } else if (state.settings.continuous) {
      setStatus(`${head} captured · ${rows.length} locator${rows.length === 1 ? "" : "s"} · keep picking…`, "ok");
    } else {
      setStatus(`${head} captured · ${rows.length} locator${rows.length === 1 ? "" : "s"}`, "ok");
    }
  };

  const restoreLast = async () => {
    const selectionSeq = state.payloadSeq;
    const tabId = await resolveTabId(true);
    if (selectionSeq !== state.payloadSeq) return false;
    const response = await runtimeSend({ type: "DI_GET_LAST", tabId });
    if (response && response.payload && tabId === state.tabId && selectionSeq === state.payloadSeq) {
      if (!state.payload) handlePayload(response.payload, true, tabId, response.url);
      return true;
    }
    return false;
  };

  const pingTab = async () => {
    try {
      const response = await sendToTab({ type: "DI_PING" });
      if (response && response.ok) {
        state.contentAvailable = true;
        state.picking = !!response.picking;
        setHint("");
        updatePickerUi();
        if (response.picking) setStatus("Picking is active — click an element.");
        return true;
      }
    } catch (_) { /* no content script */ }
    state.contentAvailable = false;
    if (!state.payload) {
      setHint("No content script responded. Open an http(s) page or reload after installing the extension.");
    }
    return false;
  };

  /* ---------------------------------------------------------------- */
  /* Events                                                           */
  /* ---------------------------------------------------------------- */

  const bindEvents = () => {
    $("di-pick").addEventListener("click", startPicker);
    $("di-stop").addEventListener("click", stopPicker);

    $("di-continuous").addEventListener("change", (event) => {
      state.settings.continuous = event.target.checked;
      persistSettings();
      if (state.picking) {
        sendToTab({
          type: "DI_START",
          continuous: state.settings.continuous,
          mode: state.pickMode
        }).catch(() => {});
      }
      toast(state.settings.continuous ? "Continuous picking enabled" : "Single-pick mode");
    });

    $("di-filter").addEventListener("input", (event) => {
      state.filter = event.target.value.trim().toLowerCase();
      state.countNodes = new Map();
      for (const group of GROUPS) renderGroup(group);
      refreshSaveButtons();
      syncToolbarCopy();
    });
    $("di-filter").addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !event.target.value) return;
      event.preventDefault();
      event.target.value = "";
      state.filter = "";
      state.countNodes = new Map();
      for (const group of GROUPS) renderGroup(group);
      refreshSaveButtons();
      syncToolbarCopy();
    });

    $("di-unique").addEventListener("change", (event) => {
      state.settings.unique = event.target.checked;
      persistSettings();
      state.countNodes = new Map();
      for (const group of GROUPS) renderGroup(group);
      refreshSaveButtons();
      syncToolbarCopy();
    });

    $("di-strategy").addEventListener("change", (event) => {
      state.settings.strategy = event.target.value;
      persistSettings();
      state.countNodes = new Map();
      for (const group of GROUPS) renderGroup(group);
      refreshSaveButtons();
      syncToolbarCopy();
    });

    $("di-expand").addEventListener("click", () => {
      const button = $("di-expand");
      const shouldCollapse = !button || button.textContent.trim() === "Collapse all";
      for (const id of SECTION_CARDS) {
        state.settings.collapsed[id] = shouldCollapse;
        const card = $(id);
        if (card) card.classList.toggle("collapsed", shouldCollapse);
        const toggle = card ? card.querySelector(".section-toggle") : null;
        if (toggle) toggle.setAttribute("aria-expanded", shouldCollapse ? "false" : "true");
      }
      syncExpandLabel();
      persistSettings();
    });

    for (const group of GROUPS) {
      const card = $(group.card);
      const toggle = card ? card.querySelector(".section-toggle") : null;
      if (toggle) {
        toggle.addEventListener("click", () => {
          const next = !state.settings.collapsed[group.card];
          state.settings.collapsed[group.card] = next;
          card.classList.toggle("collapsed", next);
          toggle.setAttribute("aria-expanded", next ? "false" : "true");
          syncBulkLabelAfterToggle();
          persistSettings();
        });
      }
      const copy = $(group.copy);
      if (copy) {
        copy.addEventListener("click", () => {
          const text = groupText(group.key);
          if (!text) return toast("Nothing visible to copy", "bad");
          copyText(text, `Copied ${group.label} locators`);
        });
      }
    }

    for (const id of EXTRA_CARDS) {
      const card = $(id);
      const toggle = card ? card.querySelector(".section-toggle") : null;
      if (!toggle) continue;
      toggle.addEventListener("click", () => {
        const next = !state.settings.collapsed[id];
        state.settings.collapsed[id] = next;
        card.classList.toggle("collapsed", next);
        toggle.setAttribute("aria-expanded", next ? "false" : "true");
        syncBulkLabelAfterToggle();
        persistSettings();
      });
    }

    $("di-ref-set").addEventListener("click", startReference);
    $("di-ref-clear").addEventListener("click", clearReference);

    $("di-copy-all").addEventListener("click", () => {
      const text = allLocatorText();
      if (!text) return toast(state.payload ? "Nothing visible to copy" : "Pick an element first", "bad");
      copyText(text, "Copied visible locators");
    });
    $("di-export").addEventListener("click", exportAll);
    $("di-reset").addEventListener("click", resetSettings);

    $("di-info-copy").addEventListener("click", () => {
      const text = summaryText();
      if (!text) return toast("Pick an element first", "bad");
      copyText(text, "Copied element summary");
    });

    $("di-lang").addEventListener("change", (event) => {
      state.settings.lang = event.target.value;
      $("di-await").disabled = state.settings.lang !== "js";
      persistSettings();
      renderGroup(GROUPS.find((group) => group.key === "pw"));
      renderSaved();
      refreshSaveButtons();
    });

    $("di-await").addEventListener("change", (event) => {
      state.settings.await = event.target.checked;
      persistSettings();
      renderGroup(GROUPS.find((group) => group.key === "pw"));
      renderSaved();
      refreshSaveButtons();
    });

    $("di-driver-base").addEventListener("change", (event) => {
      state.settings.driverBase = event.target.value;
      persistSettings();
      renderDriver();
    });
    $("di-driver-template").addEventListener("input", (event) => {
      state.settings.driver = event.target.value;
      persistSettings();
      renderDriver();
    });
    $("di-driver-preset").addEventListener("change", (event) => {
      const preset = DRIVER_PRESETS[event.target.value];
      if (!preset) return;
      state.settings.driverBase = preset.base;
      state.settings.driver = preset.template;
      event.target.value = "";
      persistSettings();
      renderDriver();
    });
    $("di-driver-copy").addEventListener("click", () => {
      const text = $("di-driver-output").textContent;
      if (!text || text === "Pick an element and enter a template.") return toast("No command to copy", "bad");
      copyText(text, "Copied driver command");
    });

    $("di-input").addEventListener("input", scheduleLiveTest);
    $("di-input").addEventListener("keydown", (event) => {
      if (event.defaultPrevented) return;
      if (event.key === "Enter") {
        event.preventDefault();
        testInput();
      }
    });
    $("di-all-frames").addEventListener("change", () => {
      scheduleLiveTest();
      showResult("Scope changed. Test again to refresh highlights.");
    });
    $("di-watch").addEventListener("click", toggleWatch);
    $("di-type").addEventListener("change", scheduleLiveTest);
    $("di-test").addEventListener("click", () => testInput());
    $("di-prev-match").addEventListener("click", () => testInput(-1));
    $("di-next-match").addEventListener("click", () => testInput(1));
    $("di-fold").addEventListener("click", () => {
      try {
        fillTester({ testType: "xpath", testValue: DIPanel.caseInsensitiveXPath($("di-fold-text").value) });
        $("di-advice").textContent = "Full text includes descendants. Check for matching ancestors.";
      } catch (error) { $("di-advice").textContent = error.message; }
    });
    $("di-stability").addEventListener("click", () => {
      const value = $("di-input").value.trim();
      const type = $("di-type").value;
      $("di-advice").textContent = (type === "xpath" || (type === "auto" && detectType(value) === "xpath"))
        ? "Heuristic review — " + DIPanel.xpathStabilityAdvice(value).join(" ")
        : "Enter an XPath in the tester first.";
    });
    $("di-fix").addEventListener("click", fixInput);
    $("di-clear").addEventListener("click", () => {
      if (state.liveTimer) {
        clearTimeout(state.liveTimer);
        state.liveTimer = null;
      }
      state.liveSeq += 1;
      $("di-input").value = "";
      $("di-advice").textContent = "";
      $("di-fold-text").value = "";
      $("di-live-badge").hidden = true;
      clearHighlights();
    });
    $("di-click").addEventListener("click", () => runAction("click"));
    $("di-hover").addEventListener("click", () => runAction("hover"));
    $("di-type-action").addEventListener("click", () => runAction("type"));
    $("di-type-text").addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        runAction("type");
      }
    });

    $("di-heal-input").addEventListener("input", (event) => {
      state.settings.healText = event.target.value;
      // A report belongs to exactly the text that was checked.
      state.healSeq += 1;
      state.healBusy = false;
      state.healRows = [];
      renderHeal();
    });
    $("di-heal-check").addEventListener("click", checkAllHeal);
    $("di-heal-fix").addEventListener("click", fixBrokenHeal);
    $("di-heal-copy").addEventListener("click", () => {
      const text = healReport();
      if (!state.healRows.length) return toast("Check selectors first", "bad");
      copyText(text, "Copied healing report");
    });
    $("di-heal-json").addEventListener("click", exportHealJson);
    $("di-heal-csv").addEventListener("click", exportHealCsv);
    $("di-heal-clear").addEventListener("click", clearHeal);

    if (api && api.storage && api.storage.onChanged) {
      api.storage.onChanged.addListener((changes, area) => {
        if (area === "session") {
          const key = `di:panel:focus:${state.tabId}`;
          if (changes[key] && changes[key].newValue) applyFocusRequest(true);
        }
        if (area !== "local") return;
        if (changes[STORE_SAVED]) {
          const next = sanitizeSaved(changes[STORE_SAVED].newValue);
          if (JSON.stringify(next) !== JSON.stringify(state.saved)) {
            state.saved = next;
            renderSaved();
            refreshSaveButtons();
          }
        }
      });
    }

    $("di-saved-check").addEventListener("click", checkSaved);
    $("di-saved-filter").addEventListener("input", (event) => {
      state.savedFilter = event.target.value;
      renderSaved();
    });
    $("di-saved-filter").addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !event.target.value) return;
      event.preventDefault();
      event.target.value = "";
      state.savedFilter = "";
      renderSaved();
    });
    $("di-saved-import").addEventListener("click", () => $("di-saved-import-file").click());
    $("di-saved-import-file").addEventListener("change", (event) => importSavedFile(event.target.files && event.target.files[0]));
    $("di-saved-pom").addEventListener("click", exportSavedPom);
    $("di-saved-json").addEventListener("click", exportSavedJson);
    $("di-saved-csv").addEventListener("click", exportSavedCsv);
    $("di-saved-clear").addEventListener("click", clearSaved);

    document.addEventListener("keydown", (event) => {
      if (event.defaultPrevented || event.key !== "Escape") return;
      if (state.picking) {
        event.preventDefault();
        stopPicker();
      } else if (document.activeElement === $("di-input")) {
        clearHighlights();
      }
    });

    const clearPageSelection = () => {
      autocomplete.setSelection(null);
      clearTester();
      maintenance.resetPage();
      studio.resetPage();
      state.payload = null;
      state.payloadTabId = null;
      state.payloadTopUrl = "";
      state.previousPayload = null;
      state.reference = null;
      state.payloadSeq += 1;
      state.healSeq += 1;
      state.healRows = [];
      state.healBusy = false;
      state.picking = false;
      renderAll();
      updatePickerUi();
      setStatus("Page changed — pick an element.");
    };
    if (api && api.tabs) {
      if (!hasDevtools && api.tabs.onActivated) api.tabs.onActivated.addListener(({ tabId, windowId }) => {
        if (panelWindowId != null && windowId !== panelWindowId) return;
        const turn = ++activation;
        tabResolveSeq += 1;
        state.tabId = tabId;
        restoringTab = true;
        clearPageSelection();
        // A session write while the tab was inactive will not fire again.
        // Retry only after restoring this activation, including rapid A→B→A.
        restoreLast().catch(() => {}).finally(() => {
          if (turn !== activation) return;
          restoringTab = false;
          if (state.tabId === tabId) applyFocusRequest(false);
        });
      });
      if (api.tabs.onUpdated) api.tabs.onUpdated.addListener((tabId, change) => {
        if (tabId === state.tabId && (change.status === "loading" || change.url)) clearPageSelection();
      });
    }

    if (api && api.runtime && api.runtime.onMessage) {
      api.runtime.onMessage.addListener((message, sender) => {
        if (!message || !message.type) return undefined;
        const senderTab = sender && sender.tab && sender.tab.id;
        if (senderTab != null && senderTab !== state.tabId) return undefined;
        if (message.type === "DI_PICK_STOP_REQUEST") {
          if (pickerSessionId == null || pickerSessionId === message.sessionId) {
            state.picking = false;
            updatePickerUi();
            if (message.reason === "escape") setStatus("Picking stopped.");
          }
          return undefined;
        }
        if (message.type === "DI_REFERENCE" && message.payload) {
          state.reference = message.payload;
          if (state.payload) {
            state.payload.reference = message.payload;
            state.payload.axes = [];
          }
          renderAll();
          const ref = message.payload;
          state.pickMode = "element";
          setStatus(`Reference: ${ref.tag || "element"}${ref.id ? "#" + ref.id : ""} — now pick the target element.`);
          sendToTab({ type: "DI_START", continuous: !!state.settings.continuous, mode: "element" })
            .then(() => { state.picking = true; updatePickerUi(); })
            .catch(() => { state.picking = false; updatePickerUi(); });
          return undefined;
        }
        if (message.type === "DI_ELEMENT" && message.payload) {
          handlePayload(message.payload, false, senderTab, sender && sender.tab ? sender.tab.url : "");
        }
        return undefined;
      });
    }
  };

  /* ---------------------------------------------------------------- */
  /* Boot                                                             */
  /* ---------------------------------------------------------------- */

  const sanitizeSettings = (stored) => {
    const merged = Object.assign({}, DEFAULT_SETTINGS, stored && typeof stored === "object" ? stored : {});
    if (!["js", "python", "java", "csharp"].includes(merged.lang)) merged.lang = "js";
    merged.await = !!merged.await;
    merged.unique = !!merged.unique;
    merged.continuous = !!merged.continuous;
    merged.driverBase = merged.driverBase === "xpath" ? "xpath" : "css";
    merged.driver = typeof merged.driver === "string" ? merged.driver : "";
    merged.healText = ""; // Never restore pasted scripts from earlier versions.
    merged.strategy = ["all", "id", "attr", "class", "text", "path", "semantic", "other"].includes(merged.strategy)
      ? merged.strategy : "all";
    merged.collapsed = merged.collapsed && typeof merged.collapsed === "object"
      ? Object.keys(merged.collapsed).reduce((out, key) => {
        out[key] = !!merged.collapsed[key];
        return out;
      }, {})
      : {};
    return merged;
  };

  const init = async () => {
    try {
      clearLegacyPanelData();
      const storedSettings = await readStore(STORE_SETTINGS);
      if (storedSettings && typeof storedSettings === "object") {
        state.settings = sanitizeSettings(storedSettings);
        if (storedSettings.healText) await writeStore(STORE_SETTINGS, state.settings);
      }
      const storedSaved = await readStore(STORE_SAVED);
      if (Array.isArray(storedSaved)) state.saved = sanitizeSaved(storedSaved);
    } catch (_) { /* defaults are fine */ }

    autocomplete = DIPanel.initAutocomplete();
    const getPayload = () => state.payload;
    preferences = await DIPanel.initPreferences({
      getPayload, readStore, writeStore, copyText, clearHistory, autocomplete
    });
    if (!preferences.keepHistory()) await clearHistory();
    maintenance = DIPanel.initMaintenance({
      getPayload, copyText, toast,
      scanPage: includeNested => sendToTab({ type: "DI_SCAN_POM", includeNested }),
      testXPath: value => sendToTab({ type: "DI_TEST", locatorType: "xpath", value, highlight: false, aggregateFrames: true })
    });
    studio = DIPanel.initStudio(() => {
      if (state.payload?.insights?.closed || state.payload?.frame?.crossOrigin) return null;
      const row = state.payload?.playwright?.find(item => item.count === 1 && DIPanel.validPlaywrightLocator(item.selector));
      return row ? { type: "playwright", locator: row.selector, testIdAttribute: state.payload.testIdAttribute } : null;
    }, () => preferences.testId(), value => sendToTab({
      type: "DI_TEST", locatorType: "playwright", value, highlight: false, recommend: true
    }));
    $("di-jump").addEventListener("change", event => {
      const target = $(event.target.value);
      if (!target) return;
      event.target.value = "";
      if (target.tagName === "DETAILS") target.open = true;
      if (target.classList.contains("collapsed")) ensureExpanded(target.id);
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "start" });
    });
    bindEvents();
    applySettings();
    renderAll();
    await resolveTabId(true);

    const restored = await restoreLast();
    const alive = await pingTab();
    focusReady = true;
    applyFocusRequest();
    if (!restored && !alive) {
      setStatus("Open an http(s) page, then pick an element.");
    } else if (!restored) {
      setStatus("Ready — pick an element.");
    }
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
