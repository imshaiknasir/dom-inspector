(() => {
  const DI = globalThis.DIPanel;
  const key = "di:preferences";
  const $ = id => document.getElementById(id);
  DI.initPreferences = async ({ readStore, writeStore, copyText, clearHistory, getPayload, autocomplete }) => {
    const form = $("di-pref-form");
    const field = name => form.elements.namedItem(name);
    let prefs;
    function apply(data = {}) {
      prefs = { ...data };
      for (const key of ["custom", "excluded"]) {
        prefs[key] = Array.isArray(data[key]) ? data[key].filter(s => typeof s === "string") : [];
      }
      if (![16, 17, 27, 49].includes(prefs.version)) prefs.version = 49;
      if (!["100", "115", "130"].includes(prefs.size)) prefs.size = "100";
      if (!["single", "double"].includes(prefs.quote)) prefs.quote = "single";
      if (typeof prefs.testId !== "string") prefs.testId = "data-testid";
      field("testId").value = prefs.testId || "data-testid";
      for (const name of ["custom", "excluded"]) field(name).value = (prefs[name] || []).join(", ");
      field("quote").value = prefs.quote || "single";
      field("version").value = String(prefs.version || 49);
      field("size").value = prefs.size || "100";
      for (const name of ["noAttributes", "disableSuggestions", "hideMenus"]) field(name).checked = prefs[name] === true;
      autocomplete.setEnabled(!field("disableSuggestions").checked);
      field("history").checked = prefs.sessionHistory === true;
      document.body.style.zoom = Number(field("size").value) / 100;
    }
    function render(payload) {
      const info = payload?.insights || {};
      const warnings = [];
      if (info.closed) warnings.push("Closed shadow root. Contents are inaccessible. Locators refer only to the host.");
      if (payload?.frame?.crossOrigin) warnings.push("Cross-origin frame. Top-page validation and frame paths may be unavailable.");
      if (payload?.shadow?.inShadow) warnings.push("Open shadow root. XPath cannot cross a shadow boundary.");
      $("di-boundary-warning").textContent = warnings.join(" ");
      $("di-boundary-warning").hidden = !warnings.length;
      const locator = payload?.playwright?.find(row => row.count === 1 && DI.validPlaywrightLocator(row.selector));
      const assertion = prefs.version < 49 ? "Requires Playwright 1.49 or newer."
        : info.yaml && locator && !info.closed && !payload.frame?.crossOrigin
          ? "await expect(" + locator.selector + ").toMatchAriaSnapshot(" + JSON.stringify(info.yaml) + ");"
          : "No unique supported locator or accessible role tree.";
      $("di-html").value = info.html || "";
      $("di-yaml").value = info.yaml || "";
      $("di-assertion").value = assertion;
      $("di-assertion-copy").disabled = !assertion.startsWith("await ");
      $("di-yaml-copy").disabled = !info.yaml;
      $("di-html-copy").disabled = !info.html;
    }
    apply(await readStore(key) || {});
    for (const name of ["html", "yaml", "assertion"]) {
      $("di-" + name + "-copy").addEventListener("click", () => copyText($("di-" + name).value, "Copied"));
    }
    $("di-clear-history").addEventListener("click", async () => {
      $("di-pref-status").textContent = await clearHistory()
        ? "Session pick history cleared." : "Could not clear history. Restart Chrome to clear session storage.";
    });
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const list = name => [...new Set(field(name).value.toLowerCase().split(",").map(s => s.trim()).filter(Boolean))];
      const data = {
        testId: field("testId").value.trim().toLowerCase(), custom: list("custom"), excluded: list("excluded"),
        version: Number(field("version").value), quote: field("quote").value,
        noAttributes: field("noAttributes").checked, disableSuggestions: field("disableSuggestions").checked,
        hideMenus: field("hideMenus").checked,
        size: field("size").value, sessionHistory: field("history").checked
      };
      if (![data.testId, ...data.custom, ...data.excluded].every(n => /^[a-z_][a-z0-9_-]{0,63}$/.test(n))) {
        $("di-pref-status").textContent = "Use attribute names such as data-qa, separated by commas.";
        return;
      }
      if (!data.sessionHistory) prefs.sessionHistory = false;
      const saved = await writeStore(key, data);
      if (!saved) {
        const cleared = await clearHistory();
        $("di-pref-status").textContent = "Could not save preferences. The previous history setting may still apply. Retry." +
          (cleared ? "" : " History cleanup failed. Restart Chrome to clear session entries.");
        return;
      }
      apply(data);
      if (!data.sessionHistory && !await clearHistory()) {
        $("di-pref-status").textContent = "History disabled. Restart Chrome to clear remaining session entries.";
        return;
      }
      render(getPayload());
      $("di-pref-status").textContent = "Saved. Pick again to regenerate locators.";
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes[key]) {
        apply(changes[key].newValue || {});
        if (!prefs.sessionHistory) clearHistory();
        render(getPayload());
      }
    });
    return {
      render, testId: () => prefs.testId || "data-testid", keepHistory: () => prefs.sessionHistory === true,
      async reset() {
        // Immediately stop recording in this panel. A failed preference
        // write must not prevent the independent session cleanup attempt.
        apply();
        const saved = await writeStore(key, {});
        const cleared = await clearHistory();
        return { saved, cleared };
      }
    };
  };
})();
