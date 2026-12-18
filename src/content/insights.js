/* Picker-only previews. Never traverse a closed shadow tree or run pasted code. */
(() => {
  const DI = globalThis.DI;
  const key = "di:preferences";
  let revision = 0;
  function applyPreferences(data) {
    DI.preferences = data || {};
    if (DI.preferences.hideMenus === true) DI.picker?.clearContext();
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[key]) {
      revision++;
      applyPreferences(changes[key].newValue);
    }
  });
  chrome.storage.local.get(key).then(data => {
    if (!revision) applyPreferences(data[key]);
  }).catch(() => {});

  // Build a bounded HTML excerpt as text. Avoid cloning custom elements,
  // loading resources, or reading live form values.
  const sensitive = name => /^(value|nonce|srcdoc|on.*|href|src|action|formaction|style)$|token|password|secret|credential|session|auth|api[-_]?key/i.test(name);
  const preview = element => {
    let left = 60;
    function visit(node, depth) {
      if (--left < 0 || depth > 5) return "…";
      if (node.nodeType === 3) return node.data.slice(0, 180).replaceAll("&", "&amp;").replaceAll("<", "&lt;");
      if (node.nodeType !== 1) return "";
      const tag = node.localName;
      if (/^(script|style|noscript|textarea|template)$/i.test(tag) || node.isContentEditable) return "<" + tag + ">…</" + tag + ">";
      let html = "<" + tag;
      for (const attr of Array.from(node.attributes).slice(0, 20)) {
        const value = sensitive(attr.name)
          ? "…" : attr.value.slice(0, 160);
        html += ' ' + attr.name + '="' + value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;") + '"';
      }
      html += ">";
      if (/^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/.test(tag)) return html;
      for (const child of node.childNodes) {
        html += visit(child, depth + 1);
        if (left <= 0 || html.length > 4096) { html += "…"; break; }
      }
      return html + "</" + tag + ">";
    }
    return visit(element, 0).slice(0, 4096);
  };

  // A conservative role/name subset of Playwright ARIA snapshot YAML.
  // Quote each YAML scalar separately from the embedded role-name string.
  function snapshotStates(node, role) {
    const states = [];
    const checkedRoles = ["checkbox", "radio", "switch", "menuitemcheckbox", "menuitemradio"];
    if (checkedRoles.includes(role)) {
      const aria = node.getAttribute("aria-checked");
      const native = node.localName === "input" && ["checkbox", "radio"].includes(node.type);
      if (native && node.indeterminate || !native && aria === "mixed") states.push("[checked=mixed]");
      else if (native ? node.checked : aria === "true") states.push("[checked]");
    }
    const disabledRoles = ["button", "checkbox", "combobox", "gridcell", "link", "listbox", "menuitem", "menuitemcheckbox", "menuitemradio", "option", "radio", "scrollbar", "searchbox", "slider", "spinbutton", "switch", "tab", "textbox", "treeitem"];
    if (disabledRoles.includes(role)) {
      let current = node, ariaDisabled;
      while (current) {
        const value = current.getAttribute?.("aria-disabled");
        if (value === "true" || value === "false") { ariaDisabled = value === "true"; break; }
        current = current.parentElement || current.getRootNode()?.host;
      }
      if (node.matches(":disabled") || ariaDisabled) states.push("[disabled]");
    }
    if (["button", "combobox", "treeitem"].includes(role) && node.getAttribute("aria-expanded") === "true") states.push("[expanded]");
    if (role === "button" && node.getAttribute("aria-pressed") === "true") states.push("[pressed]");
    else if (role === "button" && node.getAttribute("aria-pressed") === "mixed") states.push("[pressed=mixed]");
    return states.length ? " " + states.join(" ") : "";
  }

  function snapshot(element) {
    const lines = [];
    let remaining = 100;
    function walk(node, indent, depth) {
      if (--remaining < 0 || depth > 10 || !DI.util.isVisible(node) || node.getAttribute("aria-hidden") === "true") return;
      const role = DI.playwright.implicitRole(node);
      if (role && /^[a-z]+$/.test(role) && !["none", "presentation", "generic"].includes(role)) {
        const name = DI.util.normalizeText(DI.playwright.accessibleName(node)).slice(0, 140);
        lines.push({ indent, text: role + (name ? " " + JSON.stringify(name) : "") + snapshotStates(node, role) });
        indent++;
      }
      for (const child of (node.shadowRoot || node).children) {
        if (remaining <= 0) break;
        walk(child, indent, depth + 1);
      }
    }
    walk(element, 0, 0);
    return lines.map(({indent, text}, i) => "  ".repeat(indent) + "- " + JSON.stringify(text)
      + (lines[i + 1]?.indent > indent ? ":" : "")).join("\n");
  }

  DI.insights = element => {
    const result = {
      attributes: Array.from(element.attributes).slice(0, 40).map(({ name, value }) => ({
        name, value: sensitive(name) || value.length > 160 ? null : value
      }))
    };
    try { result.html = preview(element); } catch (_) {}
    try { result.yaml = snapshot(element); } catch (_) {}
    try {
      // Chromium can identify the host even when composedPath hides internals.
      result.closed = !element.shadowRoot && chrome.dom?.openOrClosedShadowRoot(element)?.mode === "closed";
    } catch (_) {}
    return result;
  };
})();
