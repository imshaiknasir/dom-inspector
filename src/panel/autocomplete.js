/* Attribute suggestions for the locator tester. Never evaluates locator text. */
(() => {
  'use strict';
  const DI = globalThis.DIPanel = globalThis.DIPanel || {};
  const xpathLiteral = value => {
    const text = String(value);
    if (!text.includes("'")) return "'" + text + "'";
    if (!text.includes('"')) return '"' + text + '"';
    return 'concat(' + text.split("'").map(part => "'" + part + "'").join(', "\'", ') + ')';
  };
  const cssLiteral = value => '"' + String(value).replace(/["\\\n\r\f\x00-\x1f\x7f]/g, char => {
    if (char === '"' || char === '\\') return '\\' + char;
    return '\\' + char.charCodeAt(0).toString(16) + ' ';
  }) + '"';
  function suggestions(input, cursor, attributes) {
    const text = String(input || '');
    const offset = Math.max(0, Math.min(Number.isInteger(cursor) ? cursor : text.length, text.length));
    const before = text.slice(0, offset);
    const xpath = before.match(/\[\s*@([A-Za-z_][\w:.-]*|)$/);
    const css = !xpath && before.match(/\[\s*([A-Za-z_][\w-]*|)$/);
    const match = xpath || css;
    if (!match) return [];
    const prefix = match[1].toLowerCase();
    const start = offset - match[1].length;
    const suffix = text.slice(offset).match(xpath ? /^[\w:.-]*\]?/ : /^[\w-]*\]?/)[0];
    if (/^\s*=/.test(text.slice(offset + suffix.length))) return [];
    const end = offset + suffix.length;
    const result = [];
    const seen = new Set();
    for (const attribute of Array.isArray(attributes) ? attributes : []) {
      if (!attribute || typeof attribute.name !== 'string') continue;
      const name = attribute.name;
      if (!(xpath ? /^[A-Za-z_][\w:.-]*$/ : /^[A-Za-z_][\w-]*$/).test(name) || !name.toLowerCase().startsWith(prefix) || seen.has(name)) continue;
      seen.add(name);
      const sensitive = /^(value|nonce|srcdoc|on.*|href|src|action|formaction|style)$|token|password|secret|credential|session|auth|api[-_]?key/i.test(name);
      if (attribute.value != null && !sensitive) {
        const value = String(attribute.value);
        const expression = name + '=' + (xpath ? xpathLiteral(value) : cssLiteral(value)) + ']';
        result.push({ label: (xpath ? '@' : '') + name + '=' + (xpath ? xpathLiteral(value) : cssLiteral(value)), insert: expression, start, end });
      }
      result.push({ label: (xpath ? '@' : '') + name, insert: name + ']', start, end });
    }
    return result;
  }
  DI.autocompleteSuggestions = suggestions;
  DI.initAutocomplete = () => {
    const input = document.getElementById('di-input');
    const list = document.getElementById('di-suggestions');
    if (!input || !list) return { setSelection() {}, setEnabled() {} };
    let enabled = true, attributes = [], options = [], active = -1;
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', list.id);
    input.setAttribute('aria-expanded', 'false');
    list.setAttribute('role', 'listbox');
    function close() {
      options = []; active = -1; list.replaceChildren(); list.hidden = true;
      input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant');
    }
    function highlight() {
      [...list.children].forEach((item, index) => item.setAttribute('aria-selected', String(index === active)));
      if (active >= 0) {
        input.setAttribute('aria-activedescendant', list.children[active].id);
        list.children[active].scrollIntoView({ block: 'nearest' });
      }
      else input.removeAttribute('aria-activedescendant');
    }
    function choose(index) {
      const item = options[index];
      if (!item) return;
      input.setRangeText(item.insert, item.start, item.end, 'end');
      close();
      input.dispatchEvent(new Event('input', { bubbles: true }));
      // Do not reopen immediately after accepting a suggestion.
      close();
      input.focus();
    }
    function update() {
      if (!enabled || input.selectionStart !== input.selectionEnd) return close();
      options = suggestions(input.value, input.selectionStart, attributes);
      active = -1; list.replaceChildren();
      if (!options.length) return close();
      options.forEach((option, index) => {
        const row = document.createElement('div');
        row.id = list.id + '-option-' + index; row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', 'false'); row.textContent = option.label;
        row.addEventListener('pointerdown', event => event.preventDefault());
        row.addEventListener('mousedown', event => event.preventDefault());
        row.addEventListener('click', () => choose(index));
        list.appendChild(row);
      });
      list.hidden = false; input.setAttribute('aria-expanded', 'true');
      input.removeAttribute('aria-activedescendant');
    }
    input.addEventListener('input', update);
    input.addEventListener('click', update);
    input.addEventListener('blur', close);
    input.addEventListener('keydown', event => {
      if (!options.length) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault(); event.stopImmediatePropagation();
        active = event.key === 'ArrowDown' ? (active + 1) % options.length : (active <= 0 ? options.length - 1 : active - 1);
        highlight();
      } else if (event.key === 'Enter' && active >= 0) {
        event.preventDefault(); event.stopImmediatePropagation(); choose(active);
      } else if (event.key === 'Escape') {
        event.preventDefault(); event.stopImmediatePropagation(); close();
      } else if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Tab'].includes(event.key)) {
        close();
      }
    });
    close();
    return { setEnabled(value) {
      enabled = value;
      input.setAttribute('aria-autocomplete', enabled ? 'list' : 'none');
      close();
    }, setSelection(payload) {
      const values = payload && payload.insights && payload.insights.attributes;
      attributes = Array.isArray(values) ? values.filter(item => item && typeof item.name === "string").map(item => ({ name: item.name, value: item.value })) : [];
      close();
    } };
  };
})();
