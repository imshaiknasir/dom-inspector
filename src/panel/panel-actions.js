/* DOM Inspector — locator action runner injected with chrome.scripting.
 *
 * pageAction must stay self-contained: Chrome serializes this function and
 * evaluates it in the inspected frame. It never references anything outside
 * its own body.
 */
(() => {
  "use strict";
  const DI = (globalThis.DIPanel = globalThis.DIPanel || {});

  const pageAction = function inspectAction(kind, type, rawValue, text, perform, testIdAttribute = "data-testid", token, checkTarget, requestApproval) {
    const result = {
      matched: 0,
      tag: "",
      text: "",
      typable: false,
      performed: false,
      error: null,
      url: location.href
    };

    // The final injection may have waited in Chrome's queue. Ask the
    // initiating panel to recount and recheck focus *after* arriving here.
    // The reply grants one attempt, never a substitute for local checks.
    if (perform === true && requestApproval) {
      const denied = () => ({ ...result, error: "Page, target or active window changed, or the panel is unavailable." });
      if (window !== window.top || !token) return denied();
      const record = globalThis[Symbol.for("dom-inspector.pending-action")];
      if (!record || record.token !== token || record.until <= performance.now()) return denied();
      let timer;
      const timeout = new Promise(resolve => {
        timer = setTimeout(() => resolve(null), record.until - performance.now());
      });
      const approval = Promise.resolve().then(() => chrome.runtime.sendMessage({
        type: "DI_AUTHORIZE_ACTION", token
      }));
      return Promise.race([approval, timeout]).then(reply => reply?.approved === true
        ? inspectAction(kind, type, rawValue, text, true, testIdAttribute, token)
        : denied(), denied).finally(() => clearTimeout(timer));
    }

    try {
      const value = String(rawValue || "").trim();
      const wanted = type === "auto"
        ? (/^page\.|^getBy|^locator\(/.test(value) ? "playwright"
          : /^\/\/|^\(\/|^\.\/|^\(/.test(value) ? "xpath" : "css")
        : type;

      // One isolated-world slot per document. Concurrent probes supersede
      // each other safely. Consume before resolving, even on failure.
      const slot = Symbol.for("dom-inspector.pending-action");
      const pending = token && perform ? globalThis[slot] : null;
      if (token && !checkTarget && perform !== "confirm") {
        clearTimeout(globalThis[slot]?.timer);
        delete globalThis[slot];
      }
      if (token && wanted !== "playwright" && window !== window.top) {
        // The accessible parent walks this document itself. An inaccessible
        // parent starts a separate group, counted by the panel.
        try { if (window.parent.document) return result; } catch (_) { /* separate origin */ }
      }
      const roots = [];
      const seenDocs = new Set();
      const walk = (root) => {
        if (!root || roots.indexOf(root) !== -1) return;
        roots.push(root);
        let nodes;
        try { nodes = root.querySelectorAll("*"); } catch (_) { return; }
        for (let i = 0; i < nodes.length; i += 1) {
          const node = nodes[i];
          if (node.shadowRoot) walk(node.shadowRoot);
          if (node.tagName === "IFRAME" || node.tagName === "FRAME") {
            let doc = null;
            try { doc = node.contentDocument; } catch (_) { /* cross-origin */ }
            if (doc && !seenDocs.has(doc)) {
              seenDocs.add(doc);
              walk(doc);
            }
          }
        }
      };
      seenDocs.add(document);
      walk(document);

      const norm = (input) => String(input == null ? "" : input).replace(/\s+/g, " ").trim();
      // Restrict regexes to a linear-time subset of JavaScript's backtracking engine.
        // One quantified atom is allowed; quantified groups, assertions and backreferences are not.
        const safeRegex = (source, flags = "") => {
          if (source.length > 256) return false;
          let inClass = false, repeats = 0, previous = "";
          for (let i = 0; i < source.length; i++) {
            const ch = source[i];
            if (ch === "\\") {
              const next = source[++i];
              if (!next || /[1-9k]/.test(next)) return false;
              previous = "atom"; continue;
            }
            if (inClass) { if (ch === "]") { inClass = false; previous = "atom"; } continue; }
            if (ch === "[") { inClass = true; continue; }
            if (ch === "(" && source[i + 1] === "?") {
              if (source[i + 2] !== ":") return false;
              i += 2; previous = "open"; continue;
            }
            if (ch === "*" || ch === "+" || ch === "?" || ch === "{") {
              if (ch === "{") {
                const match = source.slice(i).match(/^\{(\d+)(?:,(\d*))?\}/);
                if (!match) return false;
                if (Number(match[1]) > 100 || (match[2] && Number(match[2]) > 100)) return false;
                i += match[0].length - 1;
              }
              if (previous !== "atom" || ++repeats > 1) return false;
              previous = "repeat"; continue;
            }
            if (ch === ")") previous = "group";
            else if (ch === "(" || ch === "|" || ch === "^" || ch === "$") previous = "other";
            else previous = "atom";
          }
          return !inClass && (!repeats || (source.startsWith("^") && !source.includes("|") && !flags.includes("m")));
        };
      const regexTest = (regex, text) => {
        regex.lastIndex = 0;
        return regex.test(String(text));
      };
      const ignoredText = ["script", "style", "noscript", "template"];
      const visibleText = (node) => {
        let out = "";
        for (const child of node.childNodes) {
          if (child.nodeType === 3) { out += child.nodeValue; continue; }
          if (child.nodeType !== 1 || ignoredText.includes(tagOf(child))) continue;
          out += visibleText(child);
        }
        return out;
      };
      const isNameHidden = (node) => {
        if (node.hidden || attr(node, "aria-hidden") === "true") return true;
        const view = node.ownerDocument && node.ownerDocument.defaultView;
        const style = view ? view.getComputedStyle(node) : null;
        return !!style && (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse");
      };
      /* Accessible name from content also incorporates image alt text and
         embedded input values, unlike rendered text matching. */
      const contentName = (node) => {
        let out = "";
        for (const child of node.childNodes) {
          if (child.nodeType === 3) { out += " " + child.nodeValue; continue; }
          if (child.nodeType !== 1 || ignoredText.includes(tagOf(child))) continue;
          if (isNameHidden(child)) continue;
          const tag = tagOf(child);
          if (tag === "svg") {
            const title = child.querySelector("title");
            out += " " + (attr(child, "aria-label") || (title && title.textContent) || "");
            continue;
          }
          if (tag === "img") { out += " " + attr(child, "alt"); continue; }
          if (tag === "input") {
            const inputType = (attr(child, "type") || "text").toLowerCase();
            if (["submit", "button", "reset"].includes(inputType)) {
              out += " " + (attr(child, "value") || (inputType === "submit" ? "Submit" : ""));
            }
            continue;
          }
          out += " " + contentName(child);
        }
        return out;
      };
      const textEquals = (actual, wanted, exact) => {
        const value = norm(actual);
        const needle = norm(wanted);
        return exact ? value === needle : value.toLowerCase().includes(needle.toLowerCase());
      };
      const attr = (node, name) => (node.getAttribute && node.getAttribute(name)) || "";
      const tagOf = (node) => (node.tagName || "").toLowerCase();
      const allElements = () => {
        const list = [];
        const seen = new Set();
        for (const root of roots) {
          let nodes;
          try { nodes = root.querySelectorAll("*"); } catch (_) { continue; }
          for (const node of nodes) {
            if (!seen.has(node)) {
              seen.add(node);
              list.push(node);
            }
          }
        }
        return list;
      };
      const isVisible = (node) => {
        if (!node || node.nodeType !== 1) return false;
        const view = node.ownerDocument && node.ownerDocument.defaultView;
        const style = view ? view.getComputedStyle(node) : null;
        if (!style) return true;
        if (style.display === "none") return false;
        if (style.visibility === "hidden" || style.visibility === "collapse") return false;
        for (const rect of node.getClientRects()) {
          if (rect.width > 0 && rect.height > 0) return true;
        }
        return false;
      };
      const queryCss = (scope, selector) => {
        const trimmed = selector.trim();
        if (!trimmed) return [];
        const wantsVisible = /:visible\b/.test(trimmed);
        let css = trimmed.replace(/^css=/, "").replace(/:visible\b/g, "").trim();
        if (!css) {
          if (!wantsVisible) return [];
          css = "*";
        }
        let nodes = [];
        try { nodes = [...scope.querySelectorAll(css)]; } catch (_) { nodes = []; }
        return wantsVisible ? nodes.filter(isVisible) : nodes;
      };

      // Playwright only treats header/footer as landmarks when they are not
      // nested inside sectioning content.
      const bodyScoped = (node) => {
        let parent = node.parentElement;
        while (parent) {
          if (["article", "aside", "main", "nav", "section"].includes(tagOf(parent))) return false;
          parent = parent.parentElement;
        }
        return true;
      };
      const named = (node) => !!(attr(node, "aria-label") || attr(node, "aria-labelledby") || attr(node, "title"));
      const implicitRole = (node) => {
        const explicit = (attr(node, "role") || "").split(/\s+/)[0];
        if (explicit) return explicit;
        const tag = tagOf(node);
        if (tag === "a" || tag === "area") return node.hasAttribute("href") ? "link" : null;
        if (tag === "button") return "button";
        if (tag === "input") {
          const inputType = (attr(node, "type") || "text").toLowerCase();
          if (inputType === "hidden") return null;
          if (inputType === "file") return "button";
          if (["button", "submit", "reset", "image"].includes(inputType)) return "button";
          if (inputType === "checkbox") return "checkbox";
          if (inputType === "radio") return "radio";
          if (inputType === "range") return "slider";
          if (inputType === "number") return "spinbutton";
          if (inputType === "search") return "searchbox";
          return "textbox";
        }
        if (tag === "select") return node.multiple || Number(attr(node, "size") || 0) > 1 ? "listbox" : "combobox";
        if (tag === "img") return node.hasAttribute("alt") && attr(node, "alt") === "" ? null : "img";
        if (tag === "section") return named(node) ? "region" : null;
        if (tag === "form") return named(node) ? "form" : null;
        if (tag === "header") return bodyScoped(node) ? "banner" : null;
        if (tag === "footer") return bodyScoped(node) ? "contentinfo" : null;
        if (tag === "th") return (attr(node, "scope") || "").toLowerCase() === "row" ? "rowheader" : "columnheader";
        const map = {
          details: "group", menu: "list", dt: "term", dd: "definition",
          output: "status", meter: "meter", search: "search",
          aside: "complementary",
          caption: "caption",
          dialog: "dialog",
          fieldset: "group",
          figure: "figure",
          hr: "separator",
          progress: "progressbar",
          option: "option",
          tbody: "rowgroup",
          tfoot: "rowgroup",
          thead: "rowgroup",
          textarea: "textbox",
          h1: "heading", h2: "heading", h3: "heading", h4: "heading", h5: "heading", h6: "heading",
          ul: "list", ol: "list", li: "listitem", table: "table", tr: "row", td: "cell",
          nav: "navigation", main: "main", article: "article"
        };
        return map[tag] || null;
      };

      const labelFor = (node) => {
        const id = attr(node, "id");
        const labels = [];
        if (id) {
          const root = node.getRootNode ? node.getRootNode() : document;
          let candidates = [];
          try { candidates = root.querySelectorAll ? [...root.querySelectorAll("label[for]")] : []; } catch (_) { candidates = []; }
          for (const label of candidates) {
            if (label.getAttribute("for") === id) labels.push(label);
          }
        }
        const wrapping = node.closest ? node.closest("label") : null;
        if (wrapping && !labels.includes(wrapping)) labels.push(wrapping);
        return labels.map((label) => norm(label.textContent)).filter(Boolean).join(" ");
      };

      const NAME_FROM_CONTENT = [
        "button", "cell", "checkbox", "columnheader", "gridcell", "heading",
        "link", "menuitem", "menuitemcheckbox", "menuitemradio", "option",
        "radio", "row", "rowheader", "switch", "tab", "tooltip", "treeitem"
      ];
      const accessibleName = (node) => {
        const aria = attr(node, "aria-label");
        if (aria) return aria;
        const labelledBy = attr(node, "aria-labelledby");
        if (labelledBy) {
          const root = node.getRootNode ? node.getRootNode() : document;
          const name = labelledBy.split(/\s+/).map((id) => {
            const target = root.getElementById ? root.getElementById(id) : null;
            return target ? norm(target.textContent) : "";
          }).join(" ").trim();
          if (name) return name;
        }
        const fromLabel = labelFor(node);
        if (fromLabel) return fromLabel;
        if (attr(node, "alt")) return attr(node, "alt");
        const tag = tagOf(node);
        if (tag === "input") {
          const inputType = (attr(node, "type") || "text").toLowerCase();
          if (["submit", "button", "reset"].includes(inputType)) {
            return attr(node, "value") || (inputType === "submit" ? "Submit" : "");
          }
        }
        const namedChild = { fieldset: "legend", table: "caption", figure: "figcaption" }[tag];
        if (namedChild) {
          const child = Array.from(node.children).find((item) => tagOf(item) === namedChild);
          if (child && norm(child.textContent)) return norm(child.textContent);
        }
        const role = implicitRole(node);
        if (NAME_FROM_CONTENT.includes(role) ||
            ["button", "a", "option", "td", "th", "h1", "h2", "h3", "h4", "h5", "h6"].includes(tag)) {
          const contents = norm(contentName(node));
          if (contents) return contents;
        }
        return attr(node, "title") || attr(node, "placeholder") || "";
      };

      const textMatches = (node, needle, exact, pattern) => {
        if (ignoredText.includes(tagOf(node))) return false;
        const matches = (text) => (pattern ? regexTest(pattern, text) : textEquals(text, needle, exact));
        const own = norm(visibleText(node));
        if (!own) return false;
        if (!matches(own)) return false;
        for (const child of node.children) {
          if (ignoredText.includes(tagOf(child))) continue;
          const childText = norm(visibleText(child));
          if (childText && matches(childText)) return false;
        }
        return true;
      };

      const unescapeValue = (value) => {
        let out = "";
        let i = 0;
        while (i < value.length) {
          const ch = value[i];
          if (ch !== "\\") { out += ch; i += 1; continue; }
          const next = value[i + 1];
          if (next === "u") {
            const code = parseInt(value.slice(i + 2, i + 6), 16);
            out += Number.isNaN(code) ? "" : String.fromCharCode(code);
            i += 6;
            continue;
          }
          if (next === "x") {
            const code = parseInt(value.slice(i + 2, i + 4), 16);
            out += Number.isNaN(code) ? "" : String.fromCharCode(code);
            i += 4;
            continue;
          }
          const map = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", v: "\v", 0: "\0" };
          out += Object.prototype.hasOwnProperty.call(map, next) ? map[next] : (next || "");
          i += 2;
        }
        return out;
      };

      const readFirstString = (args) => {
        const start = args.search(/['"`/]/);
        if (start < 0) return null;
        if (args[start] === "/") {
          let pattern = "";
          let inClass = false;
          let i = start + 1;
          while (i < args.length) {
            const ch = args[i];
            if (ch === "\\") {
              pattern += ch + (args[i + 1] || "");
              i += 2;
              continue;
            }
            if (ch === "[") inClass = true;
            else if (ch === "]") inClass = false;
            if (ch === "/" && !inClass) {
              let flags = "";
              i += 1;
              while (i < args.length && /[a-z]/i.test(args[i])) {
                flags += args[i];
                i += 1;
              }
              let regex = null;
              try { regex = safeRegex(pattern, flags) ? new RegExp(pattern, flags) : null; } catch (_) { regex = null; }
              return { value: pattern, end: i, regex, invalid: !regex };
            }
            pattern += ch;
            i += 1;
          }
          return null;
        }
        const quote = args[start];
        let out = "";
        let i = start + 1;
        while (i < args.length) {
          const ch = args[i];
          if (ch === "\\") {
            const next = args[i + 1];
            if (next === "u") {
              const code = parseInt(args.slice(i + 2, i + 6), 16);
              if (!Number.isNaN(code)) out += String.fromCharCode(code);
              i += 6;
              continue;
            }
            if (next === "x") {
              const code = parseInt(args.slice(i + 2, i + 4), 16);
              if (!Number.isNaN(code)) out += String.fromCharCode(code);
              i += 4;
              continue;
            }
            const map = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", v: "\v", 0: "\0" };
            out += Object.prototype.hasOwnProperty.call(map, next) ? map[next] : (next || "");
            i += 2;
            continue;
          }
          if (ch === quote) return { value: out, end: i + 1, regex: null };
          out += ch;
          i += 1;
        }
        return null;
      };

      let matches = [];
      if (wanted === "css") {
        for (const root of roots) {
          try { matches.push(...root.querySelectorAll(value)); } catch (_) { /* invalid */ }
        }
      } else if (wanted === "xpath") {
        const seen = new Set();
        for (const root of roots) {
          const doc = root.ownerDocument || root;
          try {
            const snapshot = doc.evaluate(value, root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
            for (let i = 0; i < snapshot.snapshotLength; i += 1) {
              const node = snapshot.snapshotItem(i);
              if (node && !seen.has(node)) {
                seen.add(node);
                matches.push(node);
              }
            }
          } catch (_) { /* invalid xpath */ }
        }
      } else if (globalThis.DI && globalThis.DI.validate && typeof globalThis.DI.validate.resolvePlaywright === "function") {
        // Content scripts and executeScript share Chrome's isolated world. Use
        // the same resolver as the tester; propagate errors rather than falling
        // back to a different interpretation of a locator.
        try {
          matches = globalThis.DI.validate.resolvePlaywright(value, document);
          if (!Array.isArray(matches)) throw new Error("Invalid locator resolution result");
        } catch (error) {
          result.error = error && error.message ? error.message : String(error);
          return result;
        }
      } else {
        if (token) {
          result.error = "Playwright actions require the content-script resolver. Reload the page.";
          return result;
        }
        // The legacy resolver scans for method names in the raw expression.
        // Do not let method-like text inside a literal change the target.
        const literal = /(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;
        let quoted;
        while ((quoted = literal.exec(value))) {
          if (/(?:getBy(?:Role|Text|Label|Placeholder|AltText|Title|TestId)|(?:frameLocator|locator|filter|first|last|nth))\s*\(/.test(quoted[2])) {
            result.error = "This locator requires the content-script resolver";
            return result;
          }
        }
        let expression = value.replace(/^page\./, "");
        expression = expression.replace(
          /^(?:frameLocator\((?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")\)\.)+/,
          ""
        );

        let nth = null;
        let first = false;
        let last = false;
        let filterText = null;
        let filterPattern = null;
        let stripping = true;
        while (stripping) {
          stripping = false;
          let modifier;
          if ((modifier = expression.match(/\.first\(\)\s*$/))) {
            first = true;
            expression = expression.slice(0, modifier.index);
            stripping = true;
            continue;
          }
          if ((modifier = expression.match(/\.last\(\)\s*$/))) {
            last = true;
            expression = expression.slice(0, modifier.index);
            stripping = true;
            continue;
          }
          if ((modifier = expression.match(/\.nth\((\d+)\)\s*$/))) {
            nth = Number(modifier[1]);
            expression = expression.slice(0, modifier.index);
            stripping = true;
            continue;
          }
          if ((modifier = expression.match(
            /\.filter\(\{\s*hasText:\s*(?:(['"])((?:\\.|(?!\1).)*)\1|\/((?:\\.|[^/\\])*)\/([a-z]*))\s*\}\s*\)\s*$/
          ))) {
            if (modifier[3] !== undefined) {
              try { filterPattern = safeRegex(modifier[3], modifier[4] || "") ? new RegExp(modifier[3], modifier[4] || "") : false; } catch (_) { filterPattern = false; }
            } else {
              filterText = unescapeValue(modifier[2]);
            }
            expression = expression.slice(0, modifier.index);
            stripping = true;
          }
        }

        const call = expression.match(/getBy(Role|Text|Label|Placeholder|AltText|Title|TestId)\((.*)\)\s*$/);
        const locator = !call && /^locator\(/.test(expression);

        if (call) {
          const method = call[1];
          const args = call[2];
          const firstValue = readFirstString(args);
          const firstText = firstValue ? firstValue.value : "";
          const firstPattern = firstValue ? firstValue.regex : null;
          const firstInvalid = !firstValue || !!firstValue.invalid ||
            (!firstValue.regex && firstValue.value === "");
          const rest = firstValue ? args.slice(firstValue.end) : "";
          const exact = /exact:\s*true/.test(rest);
          const firstMatch = (actual) => (firstPattern ? regexTest(firstPattern, actual) : textEquals(actual, firstText, exact));
          let namePattern = null;
          let nameValue = "";
          let invalidPattern = false;

          const nameString = rest.match(/name:\s*(['"])((?:\\.|(?!\1).)*)\1/);
          const nameRegex = rest.match(/name:\s*\/((?:\\.|[^/\\])*)\/([a-z]*)/);
          if (nameRegex) {
            try { namePattern = safeRegex(nameRegex[1], nameRegex[2] || "") ? new RegExp(nameRegex[1], nameRegex[2] || "") : null; if (!namePattern) invalidPattern = true; } catch (_) { namePattern = null; invalidPattern = true; }
          } else if (nameString) {
            nameValue = unescapeValue(nameString[2]);
          } else if (/name\s*:/.test(rest)) {
            invalidPattern = true;
          }

          const all = allElements();
          if (firstInvalid || invalidPattern) {
            /* Invalid regex arguments match nothing rather than everything. */
          } else if (method === "Role") {
            for (const node of all) {
              if (implicitRole(node) !== firstText) continue;
              if (!/includeHidden:\s*true/.test(rest)) {
                let ancestor = node;
                let hidden = false;
                while (ancestor && ancestor.nodeType === 1) {
                  if (isNameHidden(ancestor)) { hidden = true; break; }
                  ancestor = ancestor.parentElement || (ancestor.getRootNode().host || null);
                }
                if (hidden) continue;
              }
              const state = (key) => {
                const option = rest.match(new RegExp("\\b" + key + ":\\s*(true|false)"));
                return option ? option[1] === "true" : null;
              };
              const checked = state("checked");
              const disabled = state("disabled");
              if (checked !== null && (attr(node, "aria-checked") ? attr(node, "aria-checked") === "true" : !!node.checked) !== checked) continue;
              if (disabled !== null && (!!node.matches(":disabled") || !!node.closest('[aria-disabled="true"]')) !== disabled) continue;
              const level = rest.match(/level:\s*(\d+)/);
              if (level && Number(attr(node, "aria-level") || (tagOf(node).match(/^h([1-6])$/) || [])[1]) !== Number(level[1])) continue;
              if (namePattern) {
                if (!regexTest(namePattern, norm(accessibleName(node)))) continue;
              } else if (nameValue) {
                if (!textEquals(accessibleName(node), nameValue, exact)) continue;
              }
              matches.push(node);
            }
          } else if (method === "Text") {
            matches = all.filter((node) => textMatches(node, firstText, exact, firstPattern));
          } else if (method === "Label") {
            const seen = new Set();
            for (const node of all) {
              if (tagOf(node) === "label") {
                if (firstMatch(visibleText(node))) {
                  const id = attr(node, "for");
                  let target = null;
                  if (id) {
                    const root = node.getRootNode ? node.getRootNode() : document;
                    target = root.getElementById ? root.getElementById(id) : null;
                  }
                  if (!target) target = node.querySelector("input, select, textarea");
                  if (target && !seen.has(target)) {
                    seen.add(target);
                    matches.push(target);
                  }
                }
              }
              const aria = attr(node, "aria-label");
              if (aria && firstMatch(aria) && !seen.has(node)) {
                seen.add(node);
                matches.push(node);
              }
              const labelledBy = attr(node, "aria-labelledby");
              if (labelledBy) {
                const root = node.getRootNode ? node.getRootNode() : document;
                const text = labelledBy.split(/\s+/).map((ref) => {
                  const target = root.getElementById ? root.getElementById(ref) : null;
                  return target ? norm(target.textContent) : "";
                }).join(" ").trim();
                if (text && firstMatch(text) && !seen.has(node)) {
                  seen.add(node);
                  matches.push(node);
                }
              }
            }
          } else if (method === "Placeholder") {
            matches = all.filter((node) => firstMatch(attr(node, "placeholder")));
          } else if (method === "AltText") {
            matches = all.filter((node) => firstMatch(attr(node, "alt")));
          } else if (method === "Title") {
            matches = all.filter((node) => firstMatch(attr(node, "title")));
          } else if (method === "TestId") {
            matches = all.filter((node) => {
              const actual = attr(node, testIdAttribute);
              return firstPattern ? regexTest(firstPattern, actual) : actual === firstText;
            });
          }
        } else if (locator) {
          const selectors = [];
          let rest = expression;
          let match;
          const pattern = /^locator\(\s*(['"`])((?:\\.|(?!\1).)*)\1(?:\s*,\s*\{\s*hasText:\s*(?:(['"])((?:\\.|(?!\3).)*)\3|\/((?:\\.|[^/\\])*)\/([a-z]*))\s*\})?\s*\)/;
          while ((match = rest.match(pattern))) {
            selectors.push(match[2].replace(/\\(['"`\\])/g, "$1"));
            if (match[3]) filterText = unescapeValue(match[4]);
            else if (match[5] !== undefined) {
              try { filterPattern = safeRegex(match[5], match[6] || "") ? new RegExp(match[5], match[6] || "") : false; } catch (_) { filterPattern = false; }
            }
            rest = rest.slice(match[0].length).replace(/^\./, "");
          }
          if (selectors.length) {
            let nodes = [];
            const rawSelector = selectors[0];
            const engine = rawSelector.match(/^(css|xpath|text)=([\s\S]*)$/);
            const selector = engine ? engine[2] : rawSelector;
            if ((engine && engine[1] === "xpath") ||
                (!engine && (selector.startsWith("//") || selector.startsWith("(/") ||
                  selector.startsWith("./") || selector.startsWith("(")))) {
              const seen = new Set();
              for (const root of roots) {
                const doc = root.ownerDocument || root;
                try {
                  const snapshot = doc.evaluate(selector, root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
                  for (let i = 0; i < snapshot.snapshotLength; i += 1) {
                    const node = snapshot.snapshotItem(i);
                    if (node && !seen.has(node)) {
                      seen.add(node);
                      nodes.push(node);
                    }
                  }
                } catch (_) { /* ignore */ }
              }
            } else if (engine && engine[1] === "text") {
              const text = selector.trim();
              const parsed = text ? readFirstString(text) : null;
              if (!text) {
                nodes = [];
              } else if (parsed && parsed.regex) {
                nodes = allElements().filter((node) => textMatches(node, "", false, parsed.regex));
              } else if (parsed && parsed.invalid) {
                nodes = [];
              } else if (parsed && /^['"]/.test(text) && parsed.end === text.length) {
                nodes = allElements().filter((node) => textMatches(node, parsed.value, true));
              } else {
                nodes = allElements().filter((node) => textMatches(node, selector, false));
              }
            } else {
              for (const root of roots) nodes.push(...queryCss(root, selector));
            }
            for (let i = 1; i < selectors.length; i += 1) {
              const next = [];
              for (const node of nodes) {
                const scope = node.shadowRoot || node;
                next.push(...queryCss(scope, selectors[i]));
              }
              nodes = next;
              if (!nodes.length) break;
            }
            matches = nodes;
          }
        }

        if (filterPattern === false) {
          matches = [];
        } else if (filterPattern) {
          matches = matches.filter((node) => regexTest(filterPattern, visibleText(node)));
        } else if (filterText !== null) {
          matches = matches.filter((node) => textEquals(visibleText(node), filterText, false));
        }
        if (first) matches = matches.slice(0, 1);
        if (last) matches = matches.slice(-1);
        if (nth != null && matches.length) {
          matches = matches[Number(nth)] ? [matches[Number(nth)]] : [];
        }

        const seen = new Set();
        matches = matches.filter((node) => {
          if (seen.has(node)) return false;
          seen.add(node);
          return true;
        });
      }

      if (!matches.length) {
        result.error = "No elements matched";
        return result;
      }

      const target = matches[0];
      result.matched = matches.length;
      result.tag = tagOf(target);
      result.text = norm(visibleText(target)).slice(0, 120);
      const inputType = (attr(target, "type") || "text").toLowerCase();
      const editable = !target.disabled && !target.readOnly && attr(target, "aria-disabled") !== "true";
      result.typable = editable && (tagOf(target) === "textarea" ||
        (tagOf(target) === "input" && !["checkbox", "radio", "range", "color", "file", "image", "submit", "button", "reset", "hidden"].includes(inputType)) ||
        !!target.isContentEditable);

      if (checkTarget) return matches.length === 1 && target === checkTarget;
      // Separate origins count towards ambiguity but cannot verify their
      // embedding chain. Never bind or act from a child frame group.
      if (token && window !== window.top) {
        result.unverifiedFrame = true;
        return result;
      }
      if (!perform) {
        if (token && matches.length === 1) {
          const record = {
            token, kind, wanted, value, testIdAttribute, target,
            owner: target.ownerDocument, url: location.href,
            ownerUrl: target.ownerDocument.URL, until: performance.now() + 10000
          };
          globalThis[slot] = record;
          record.timer = setTimeout(() => {
            if (globalThis[slot] === record) delete globalThis[slot];
          }, 10000);
        }
        return result;
      }
      if (matches.length !== 1) {
        result.error = `Locator matched ${matches.length} elements. Refine it to one before performing an action.`;
        return result;
      }
      const unchanged = () => token && target.isConnected && (
        pending && pending.token === token && pending.kind === kind &&
        pending.wanted === wanted && pending.value === value && pending.testIdAttribute === testIdAttribute &&
        pending.target === target && pending.owner === target.ownerDocument &&
        pending.url === location.href && pending.ownerUrl === target.ownerDocument.URL &&
        performance.now() <= pending.until && document.visibilityState === "visible"
      );
      const changed = () => {
        result.error = "Target or page changed. Check the locator and retry.";
        return result;
      };
      if (!unchanged()) return changed();

      if (perform === "confirm") return result;
      const visibleInFrames = () => {
        let node = target;
        while (node) {
          if (!isVisible(node)) return false;
          if (node.ownerDocument === document) return window === window.top;
          node = node.ownerDocument.defaultView?.frameElement;
        }
        return false;
      };
      if (!visibleInFrames()) {
        result.error = "Element is not visible";
        return result;
      }

      try { target.scrollIntoView({ block: "center", inline: "nearest" }); } catch (_) { /* ignore */ }

      const stillUnique = () => unchanged() && visibleInFrames() &&
        inspectAction(kind, type, value, "", false, testIdAttribute, token, target) === true;
      if (!stillUnique()) return changed();
      if (kind === "click") {
        if (target.disabled || attr(target, "aria-disabled") === "true") {
          result.error = "Element is disabled";
        } else {
          result.partial = true;
          target.click();
          result.performed = true;
        }
      } else if (kind === "hover") {
        if (target.disabled || attr(target, "aria-disabled") === "true") {
          result.error = "Element is disabled";
          return result;
        }
        for (const name of ["mouseover", "mouseenter", "mousemove"]) {
          if (name !== "mouseover" && !stillUnique()) {
            result.partial = true;
            result.error = "Hover interrupted after dispatch. Check the page before retrying.";
            return result;
          }
          result.partial = true;
          target.dispatchEvent(new MouseEvent(name, {
            bubbles: name !== "mouseenter", cancelable: true, view: window
          }));
        }
        result.performed = true;
      } else if (kind === "type") {
        if (target.disabled || target.readOnly || attr(target, "aria-disabled") === "true") {
          result.error = "Element is not editable";
        } else if (!result.typable) {
          result.error = "Element is not a text field";
        } else {
          const fieldReady = () => stillUnique() && !target.disabled && !target.readOnly &&
            attr(target, "aria-disabled") !== "true" && (tagOf(target) === "input"
              ? target.type === inputType : tagOf(target) === "textarea" || target.isContentEditable);
          result.partial = true;
          target.focus();
          // Focus handlers can synchronously replace or disable the field,
          // or introduce another match before the value is written.
          if (!fieldReady()) {
            result.error = "Field changed after focus. No text was entered.";
            return result;
          }
          try {
            if (tagOf(target) === "input" || tagOf(target) === "textarea") {
              const proto = tagOf(target) === "input"
                ? window.HTMLInputElement.prototype
                : window.HTMLTextAreaElement.prototype;
              const setter = Object.getOwnPropertyDescriptor(proto, "value");
              if (setter && setter.set) setter.set.call(target, String(text || ""));
              else target.value = String(text || "");
            } else {
              target.textContent = String(text || "");
            }
            for (const name of ["input", "change", "keyup"]) {
              // The setter and each handler may change the target. Stop
              // before the next event without rolling back page changes.
              if (!fieldReady()) {
                result.error = "Typing interrupted. The value may have changed and some events may have fired. Check before retrying.";
                return result;
              }
              target.dispatchEvent(new Event(name, { bubbles: true }));
            }
            result.performed = true;
          } catch (error) {
            result.error = error && error.message ? error.message : String(error);
          }
        }
      }

      if (result.performed) result.partial = false;
      try {
        const previous = target.style.outline;
        target.style.outline = "2px solid #ff6a2b";
        target.style.outlineOffset = "1px";
        setTimeout(() => {
          target.style.outline = previous;
          target.style.outlineOffset = "";
        }, 1400);
      } catch (_) { /* ignore */ }

      return result;
    } catch (error) {
      result.error = error && error.message ? error.message : String(error);
      return result;
    }
  };

  DI.pageAction = pageAction;
})();
