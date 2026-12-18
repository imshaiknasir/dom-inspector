/* Shared by the popup and panel. Only keep the locator the popup can show. */
(() => {
  const candidates = payload => {
    const css = payload?.css?.best;
    const xpath = payload?.xpath?.best;
    const rows = Array.isArray(payload?.playwright) ? payload.playwright : [];
    const pw = rows.find(row => row.count === 1) || rows[0];
    const choices = [
      { type: "css", value: css?.selector, count: css?.count },
      { type: "xpath", value: xpath?.xpath, count: xpath?.count },
      { type: "playwright", value: pw?.selector, count: pw?.count }
    ].filter(item => typeof item.value === "string" && item.value);
    return choices.filter(item => item.count === 1)
      .concat(choices.filter(item => item.count !== 1).reverse());
  };
  globalThis.DIPickSummary = {
    best: payload => candidates(payload)[0],
    recent: payload => candidates(payload).find(item =>
      item.value.length <= 1024 && !/(?:[a-z][a-z0-9+.-]*:\/\/|\/\/[a-z0-9.-]+\.[a-z]{2,}|www\.|[?&][^\s=]+[=])/i.test(item.value))
  };
})();
