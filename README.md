# DOM Inspector

Pick an element on any page and copy verified locators for Playwright, Selenium, Cypress, CSS, and XPath.

[![Manifest V3](https://img.shields.io/badge/Manifest-V3-4285F4?logo=googlechrome&logoColor=white)](https://developer.chrome.com/docs/extensions/mv3)
[![Chrome 116+](https://img.shields.io/badge/Chrome-116%2B-4285F4?logo=googlechrome&logoColor=white)](https://developer.chrome.com/docs/extensions)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](#contributing)

A clean-room Manifest V3 Chrome extension for QA engineers and SDETs. Click an element, and the panel lists ranked locators that have already been resolved against the live page, each with a match count and a unique / no-match badge.

It is an independent open-source alternative to tools like SelectorsHub. It is not affiliated with SelectorsHub, and it does not use that project's code, assets, names, or branding.

Try the [100-challenge local test bench](tests/gauntlet/README.md) for complex interaction and node-identity checks. See the [side-by-side lab findings](COMPARISON.md) and [synthetic comparison page](tests/lab/index.html). The [single-page website](https://imshaiknasir.github.io/dom-inspector/) is separate from the extension package.

## Why

Chrome DevTools can copy a CSS path or an XPath, but it will not tell you whether that selector is unique, and it will not give you a Playwright `getByRole` or a Selenium `By.*` snippet. DOM Inspector is built for the locators you actually paste into Playwright, Selenium, and Cypress tests.

Everything runs on your machine. There are no accounts, ads, analytics, remote scripts, or license checks.

## Features

- **Pick from the page** — hover to highlight, click to inspect. Works in open shadow roots and same-origin iframes. Cancel with **Stop** or `Esc`. Continuous picking stays on until you stop it.
- **Verified locators** — CSS, XPath, Playwright, Selenium, Cypress, JavaScript, jQuery, and testRigor. Each row shows the value, the strategy, a live match count, and whether it is unique.
- **Automation-ready snippets** — Playwright `getBy*` locators in JavaScript, Python, Java, and C# (Java and C# are best-effort translations of the JavaScript locator). Selenium `By.*`. Cypress `cy.get` / `cy.xpath`, plus open-shadow chains and Selenium Java frame switches. Enter the frame before using a shadow snippet.
- **Same panel in two places** — a DevTools Elements sidebar pane and a Chrome side panel, plus a compact toolbar popup for pick, recent history, and saved locators.
- **Test, highlight, and repair** — paste a CSS, XPath, or Playwright locator to get a live count and highlight matches. **Fix** runs a local repair engine and keeps a replacement only after it re-validates as unique. Click, Hover, and Type actions are available as a best-effort check.
- **Axes reference** — pick a reference element, then a target, and get axes XPath (descendant, ancestor, siblings, following/preceding, common ancestor) with counts.
- **Batch selector healing** — paste one selector per line, flag broken or non-unique rows, and review unique suggestions separately for ambiguous rows. Export the report as JSON or CSV.
- **Saved locators** — a local list you can rename, filter, reorder, re-check, repair, and import or export as JSON or CSV. Download a Playwright page-object snippet from the saved entries.
- **Right-click copy** — the page context menu can pick an element or copy its best selector.
- **Local and private** — recent history is opt-in and lasts for one browser session. Explicit saves and settings persist locally. Light and dark themes follow the browser colour scheme.

## Install (load unpacked)

The review ZIP runs without an account, subscription, Node.js or a build step. Extract it to a folder you plan to keep. In step 3 choose the folder containing `manifest.json`. Keep that folder in place while using the extension.

Developers can also load the repository root directly.

```bash
git clone https://github.com/imshaiknasir/dom-inspector.git
```

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select the extracted extension folder or the cloned `dom-inspector` folder.
4. Open a normal `http(s)` page. Content scripts cannot run on a new-tab page, `chrome://` URLs, or the Chrome Web Store.
5. Click the toolbar icon for the popup, or open DevTools → Elements → **DOM Inspector**. The popup can also open the side panel.
6. Reload any tab that was already open before you installed or updated the extension.

Chrome 116 or newer is required. Other Chromium browsers such as Edge or Brave may load the unpacked folder, but the extension is developed and tested for Chrome.

Keyboard shortcuts (Chrome may ask you to confirm them at `chrome://extensions/shortcuts`):

| Shortcut | Action |
| --- | --- |
| `Alt+Shift+D` | Open DOM Inspector |
| `Alt+Shift+P` | Start picking an element |

## Usage

1. Press **Pick element** (or `P` in the popup, or `Alt+Shift+P`).
2. Hover the page and click the node you want. Use **Stop** or `Esc` to cancel.
3. Review the ranked locators in the panel. **Recommended** marks a leading unique CSS, XPath or Playwright candidate at pick time. **Copy** takes one row. **Copy group** takes all visible rows in that section.
4. Copy a row, or use **Test & highlight** / **Fix** on a locator you already have.

### Panel

- **Selected element** — tag, id, classes, implicit role, accessible name, text, visibility, URL, iframe depth, and shadow/frame context. Picking the same page twice shows a collapsible diff of locators that were added, removed, or whose counts changed.
- **Locator sections** — CSS, XPath, Playwright, Selenium, and Cypress/JS/jQuery. Filter by text or strategy (ID, attribute, class, text, path, semantic), switch on unique-only mode, collapse sections, copy all visible rows, or export JSON.
- **Playwright language switch** — JavaScript, Python, Java, and C#. JavaScript can be prefixed with `await`. Conversion supports a restricted set of literal locator chains; unsupported forms are reported instead of converted. Check generated Python, Java and C# against the target toolchain and regex dialect.
- **Tester** — paste CSS, XPath, or Playwright; the type is auto-detected. Counts update as you type. **Fix** repairs a broken locator through the page repair engine. Click / Hover / Type search open shadow roots and same-origin frames, and accept CSS, XPath, Playwright `getBy*` (string or regex arguments), `locator()` chains, `.first()`, `.last()`, `.nth()`, `.filter({hasText})`, and the `css=`, `xpath=`, and `text=` engines. `:visible` filters hidden matches. Action testing is best-effort and reports honestly when a field is not typable or nothing matches.
- **Driver command template** — build a runnable command from the best CSS or XPath using `{selector}`, with Selenium Java/Python, Cypress, Playwright, and TestNG presets. Values are escaped for the surrounding quotes.
- **Saved locators** — Check, Test, and Fix stay scoped to each entry's saved source page, so a locator is never rewritten against the wrong DOM. Code snippets that are not locators are kept and exported but skipped by Check. CSV exports prefix formula-like cells (`=`, `+`, `-`, `@`, tab, or newline) with an apostrophe; import removes that prefix again.

### Tools menu

Use **Tools…** in the toolbar to jump directly to any workflow. The panel runs locally and requires no account.

- **Test locator** suggests names and values from the current pick after `//*[@` in XPath or `[` in CSS. Type a prefix, use Up/Down and Enter, click an option, or press Escape. The editor uses up to 40 attributes. Long or potentially sensitive values are omitted. Changing tabs or navigating clears the suggestions. Switching tabs or navigating also clears the tester draft, type and text-to-type field. Returning to an unchanged tab can restore its own selection and retry a pending popup request.
- **Selector settings & privacy** controls CSS and XPath attribute exclusions and custom names, Playwright JavaScript quoting, test ID attribute, target version, text size and optional session history. You can also hide the page context menus, disable attribute autocomplete or skip attributes in ranked CSS and XPath, including index XPath. Frame paths, axes, other formats and selected metadata can still include attributes. Apply changes and pick again. Set the same `use.testIdAttribute` in your Playwright configuration. The generation targets gate `frameLocator` at 1.17, `getBy*` at 1.27 and ARIA assertions at 1.49. They do not check every option or convert manually pasted code to older APIs.
- **Selected element → HTML excerpt & ARIA snapshot** shows a bounded, partially redacted HTML preview, a role/name YAML approximation with selected checked and pressed states (including mixed), disabled and expanded states and a copyable assertion when a unique supported locator is available. Check the result against Playwright. The approximation omits some semantics, state, text and slotted content.
- **Record page object** starts a session for future picks. Enable Continuous to collect several elements, or add the current pick manually. Review or remove individual rows. Name and export the JavaScript or TypeScript class, or export fields and locators as CSV or XLSX. XLSX is a two-column, text-cell export; there is no XLSX import or editable spreadsheet grid. **Scan page** checks the first 100 top-document controls and collects visible ones with unique structural paths. Recheck these after layout changes. The scan deduplicates by locator string across the current recording. Export and clear before scanning a different page. The optional nested scan includes open roots and checks up to 20 frames for visible same-origin documents, preferring simple IDs over paths. Ambiguous controls are skipped. Clear before switching modes. Discovery stops at 15,000 elements and omits an incompletely checked document. Renaming collisions are recalculated after removal. The recorder requires a unique XPath in the main document or a supported, unique Playwright chain for frame and shadow targets. Navigation stops recording and retains collected entries until cleared or the panel closes.
- **Batch healing** accepts raw locators, supported single-line Playwright statements and Selenium statements, including `driver.findElement(By.xpath("//h1"))`. **Check script** extracts static quoted XPath strings from a larger paste, reports source lines and occurrence counts, flags some interpolated templates and checks up to 500 distinct expressions across reachable same-origin documents. Use **Copy XPath** on a result to copy just the expression, including failed checks. The checker does not execute scripts. Dynamic strings, concatenations, comments and language-specific escapes may be skipped or misinterpreted.
- **Test builder & converter** accepts a CSS, XPath, Playwright or Selenium locator. Enter a literal such as `By.id("save")` or a wrapped `driver.findElement(By.xpath("//h1"))` and click **Convert Selenium locator**. Literal Python forms such as `driver.find_element(By.ID, "save")` are also accepted. Use **Convert and validate batch** for up to 200 lines, including single-strategy Java @FindBy annotations, CSS and XPath. Review counts and any suggested alternatives. Copying the batch includes valid zero-match and multiple-match locators. A Playwright row’s **Add step** menu uses the builder’s Value field and generates code without acting on the page. Add and reorder actions and assertions, then copy a Playwright or Selenium JavaScript test skeleton. Enter an optional HTTP or HTTPS **Starting URL** to include navigation before the steps. This generates code locally without visiting the address. Omit credentials and sensitive parameters. Review the test before running. Selenium output requires CSS, XPath or Selenium input. Steps using the current pick retain its test ID attribute. Manually edited locators use the setting in effect when added. Keep settings consistent across steps and repick after changes. Link-text conversion approximates the link's accessible name.

### Checking the intended element

After a pick, use **Test & highlight** to compare the live matches with the actual node. A single match can still be a different element. The panel warns when the original node was replaced or removed, or when a different element matches. Pick again after a rerender. Identity feedback requires a live pick in a reachable document. A match count alone cannot establish identity.

The tester parses literal Playwright calls in order. It also accepts a subset of Playwright 1.64+ `.within(locator)` for relative matching per parent. This feature is limited to validation. Action dispatch rejects it. Nested within, frame operands and set combinations are unsupported. For example, `page.locator('.cart').getByRole('button').filter({hasText: 'Save'}).first()` scopes the search to the cart. Text such as `.getByRole('heading')` inside a quoted string remains text. Use `hasText`, `hasNotText` and `visible` to narrow the results. For a same-origin iframe, use `page.frameLocator('#checkout').getByRole('button')` or `page.locator('#checkout').contentFrame().getByRole('button')`. Click, Hover and Type require one match for CSS, XPath and Playwright. Refine ambiguous selectors before acting. The panel checks the active tab and focused window, then targets the probed Chrome document and requires the same connected node in its original document. Type rechecks after focus. The check expires after ten seconds. If a tab or window changes, select the intended page and check the locator again. An undocked DevTools window may need to be docked for these checks.

Actions are limited to the top document and same-origin descendants whose embedding elements can be checked up to the top. A cross-origin boundary blocks actions even when the frame looks visible. Open the target page directly if appropriate. CSS and XPath count matches in responding frame groups, including cross-origin duplicates. The injected runner asks the panel for a fresh recount and focus check after arriving in the pinned document. Playwright uses its explicit scope. The runner checks the original node again locally before acting.

This cannot make other frames and browser focus atomic with a page event. An inaccessible frame can be omitted, another origin can change after the recount, and the window can lose focus after approval. Layout checks do not prove a control is unobscured. Sites can reuse a node for another purpose. Use disposable test data. Type checks the field before each follow-on event. An interruption can leave a changed value or earlier events in effect. A missing reply after submission means the outcome is unknown. Check the original page before retrying. Clicks, input and network requests already sent cannot be recalled.

The tester supports same-document `.and()`, `.or()` and locator-valued `has` and `hasNot` filters. For example, `page.locator('article').filter({ has: page.locator('.price') })` checks each article for a price inside it. Use a literal `page` locator as the operand. Frame operands, unions across shadow trees, dynamic code and most functional CSS pseudo-classes inside scoped chains are outside this subset. Nested operands are limited to eight levels and 10,000 resolver calls. The test builder and page-object exporter accept a smaller set of expressions for code generation.

### Understanding counts

Generated CSS and XPath counts apply to the selected tree root. A selector unique in one shadow root can match a second copy in a hidden frame. The CSS tester first checks the top document and open shadow roots. If there are no matches, it checks reachable same-origin child frames together. XPath follows the same fallback without crossing shadow roots. Explicit Playwright frame chains scope the query to that frame. **Test & highlight** reports the total and, up to 500 matches, a visibility estimate based on layout and enclosing frames. Hidden copies still count. Select **Count all same-origin frames** to include reachable children even when the top document matches. **Previous match** and **Next match** repeat the query and scroll through the current order. They never narrow the action target. Re-test after rapid edits or DOM changes. **XPath tools** can match exact element text with ASCII case folding or flag structural risks in an XPath. These hints cannot establish stability across reloads.

**Watch for 15 seconds** samples the tester locator and its visibility estimate without scrolling or outlining matches. Open a menu or trigger a transient control while the watch runs. Check the current count, range, peak visible count, sample count and observed count changes. Samples are spaced at least 500 ms apart, so short changes can be missed. Editing the locator, changing scope, testing, picking or changing pages ends the watch. It cannot pause scripts or recover a vanished node.

Batch CSS and XPath checks also include reachable same-origin documents. Tester, batch and saved fixes must resolve uniquely to the node proposed by the repair engine. Tester and saved fixes decline ambiguous matches. For a duplicate, batch healing can offer a first-match suggestion for manual review. Reports preserve the ambiguous count and keep the suggestion separate from the fixed field. A fuzzy match can still be the wrong element for your task. Review its context before using it.

A single pick ends the picker in every participating frame. Continuous mode remains active until stopped.

### Popup and keyboard

In the popup: `P` pick, `O` open the panel, `H` batch healing, `R` refresh, `T` test the best locator, `C` copy the locators for the last pick.

In the panel:

- `Esc` clears the focused filter, stops an active picker, or clears tester highlights.
- `Enter` in the tester runs Test & highlight; in a saved name field it commits the name; in “Text to type” it runs Type.

## MCP server

The repository includes a local [Model Context Protocol](https://modelcontextprotocol.io) server in `mcp/` so coding agents can generate, verify, and heal locators against real pages. It speaks MCP over stdio, uses the official `@modelcontextprotocol/sdk`, and injects the extension's own `src/content` modules into Playwright Chromium. Use only trusted clients, URLs and HTML. The browser runs page scripts and the client receives page-derived data. A fresh context does not isolate the host.

The server requires Chromium sandbox support. Use a non-root environment. URL inputs default to loopback HTTP(S). Set `DI_MCP_ALLOWED_ORIGINS` in the server environment to restrict access to exact origins or enable a trusted development site. An empty setting permits only offline HTML. Direct file and data URLs are disabled. See [MCP security and migration](mcp/SECURITY.md) for examples and limits, including redirect traffic.

```bash
npm install
npm run install:browsers   # Playwright Chromium
npm run mcp:start          # stdio server; diagnostics on stderr
```

| Tool | What it does |
| --- | --- |
| `generate_locators` | Find an element by CSS, XPath, text, Playwright expression, or viewport coordinates and return ranked CSS, XPath, Playwright, Selenium, and Cypress locators with live counts. |
| `verify_locator` | Test an existing locator and report its type, match count, uniqueness, parser error, and matching elements. |
| `heal_locator` | Normalize/repair a broken locator, or pick one of several matches by index and regenerate a unique, re-verified locator. |
| `list_elements` | List visible interactive elements, including open shadow roots and same-origin iframes, with role, accessible name, text, and best locators. |

`verify_locator` reports its scope. CSS and XPath count the main document and reachable same-origin frames together, including hidden matches. CSS also checks open shadow roots. Playwright starts at the main document and enters frames through explicit steps. The sample limit does not cap the count. Child samples can contain their full frame URL. Uniqueness applies to this scope at inspection time. Generation and the initial repair search can be frame-local. Check `verified.unique` and the intended target before using a repair.

For a declarative page object pass `pageObject: {}` to `list_elements` alongside a trusted source. Use `pageObject: { formSelector: "#login" }` for descendants of exactly one form. Omit `selector`. This returns names, tags and structural Playwright locators for common interactive elements in the main light DOM, with 25 entries by default and a maximum of 200. Hidden elements are excluded by default. External form-associated controls, frames and shadow trees are outside this export. A locator can be null. A unique structural path can change when the page changes. Treat field names, selectors and page metadata as sensitive. The server opens a separate page for each call and cannot attach to your current tab.

Point your MCP client at the absolute path of `mcp/server.js`. Claude Code and Cursor, for example:

```json
{
  "mcpServers": {
    "dom-inspector": {
      "command": "node",
      "args": ["/absolute/path/to/dom-inspector/mcp/server.js"]
    }
  }
}
```

Codex and OpenCode snippets, exact argument schemas, and example calls/responses are in the [skill map](skills/README.md).

## Skill map

`skills/` contains agent-facing skills that make the generate / verify / heal decision explicit:

- [skills/list-elements](skills/list-elements/SKILL.md) — discover controls before targeting one.
- [skills/generate-locators](skills/generate-locators/SKILL.md) — produce framework-ready locators for a known element.
- [skills/verify-locator](skills/verify-locator/SKILL.md) — check count, uniqueness, and parser errors.
- [skills/heal-locator](skills/heal-locator/SKILL.md) — repair broken input or disambiguate repeated matches.
- [skills/locator-workflow](skills/locator-workflow/SKILL.md) — the full decision tree and safe retry loop.

The [top-level skill map](skills/README.md) includes install/config snippets for Claude Code, Codex, OpenCode, and Cursor, plus the rule for when to generate, verify, or heal instead of guessing.

## Locator coverage

- **CSS** — id, tag+id, `data-testid` / `data-test-id` / `data-test` / `data-cy`, name, aria-label, placeholder, alt, title, role, type, filtered classes, parent-id path, ancestor path, and absolute `nth-of-type` path. Eligible short, non-sensitive-looking ancestor data attributes can anchor a structural path when the ancestor is unique in its root. These are heuristics, not guarantees of future stability, and respect exclusions and the skip-attributes setting. Generated-looking ids and classes (long hashes, CSS-in-JS tokens, UUID-like values) are skipped, and every candidate is counted on the live page.
- **XPath** — id, `data-*` and common attributes, exact / contains / starts-with text, own text, a positional path anchored on an id, absolute path, indexed `(expr)[n]`, and axes. SVG nodes use `local-name()` / `name()`. Same-origin iframe chains are described. XPath inside a shadow root is unavailable, which matches browser behaviour.
- **Playwright** — `getByTestId`, `getByRole` (exact and case-insensitive regex name), `getByLabel`, `getByPlaceholder`, `getByText`, `getByAltText`, `getByTitle`, CSS/ID `locator`, engine pseudo-classes (`:visible`, `:has-text`, `:text-is`, `:text`), `frameLocator` chains, and a `.nth()` fallback when nothing is unique. Counts come from a local DOM engine, not from a Playwright test run.
- **Other formats** — Selenium `By.id`, `By.name`, `By.className`, `By.tagName`, `By.linkText`, `By.partialLinkText`, `By.cssSelector`, `By.xpath`; Cypress `cy.get` / `cy.xpath` / shadow chain; testRigor label path; `document.querySelector` and `document.evaluate`; jQuery; Selenium frame-switch and open-shadow-root snippets.

## How it compares

Facts you can check in this repository or in Chrome itself. This is not a feature-parity chart against commercial tools.

| | DOM Inspector | Chrome DevTools “Copy selector” / “Copy XPath” |
| --- | --- | --- |
| Live match count and unique / no-match badge | Yes | No |
| Playwright `getBy*` locators | Yes (JS, plus best-effort Python, Java, and C#) | No |
| Selenium `By.*` and Cypress snippets | Yes | No |
| Selector repair and batch healing | Yes, local, re-validated before display | No |
| Saved locators and a Playwright POM snippet | Yes, stored locally | No |
| Runs without a network account | Yes | Yes (built into Chrome) |
| Chrome Web Store listing | Not published yet; load unpacked | Built into Chrome |

## Extension icon

The review build uses [an original SVG](icons/dom-inspector.svg) with checked-in PNGs at 16, 32, 48 and 128 pixels. Run `node scripts/render-icons.js` after editing the SVG to regenerate them with Playwright Chromium. The orange pointer and cyan brackets are the selected design.

## Development and tests

Plain JavaScript, HTML, and CSS. There is no bundler, TypeScript, or compile step. Use Node.js 20 or newer and the `unzip` utility for the packaged-extension test. See [release checks](RELEASE.md).

```bash
npm install
npm run install:browsers   # once, for the end-to-end suite
npm test                   # unit, extension e2e, then MCP suites
npm run test:unit          # tests/*.test.js and tests/unit/*.test.js
npm run test:e2e           # tests/e2e/*.spec.js
npm run test:mcp           # MCP server through the SDK stdio client
npm run package:extension  # local, allowlisted ZIP in dist/
```

The unit suites cover CSS ranking and generated-class filtering, XPath (relative, absolute, indexed, text, axes, SVG, shadow), Playwright locators and counts, Selenium/Cypress formats, validation, iframe `frameLocator` generation, utilities, manifest integrity, and panel/popup/devtools contracts (every id used by the scripts exists in the markup). The e2e spec launches Chromium with `--load-extension`, drives the real picker, and covers the popup, axes reference, right-click copy, repair, batch healing, and saved-locator flows. The MCP suite starts the stdio server with the official SDK client and exercises every tool against fixture pages loaded over HTTP.


```
manifest.json
  background service worker     side-panel behaviour and last-pick cache
  content scripts (all frames)
    insights.js     preview, role tree and selector preferences
    util.js         escaping, deep query, shadow/iframe helpers
    css.js          ranked CSS candidates
    xpath.js        XPath variants and axes
    playwright.js   Playwright generation and local counting engine
    formats.js      Selenium, Cypress, JS, jQuery, frame, and shadow snippets
    validate.js     detection, validation, highlighting
    repair.js       selector repair loop
    picker.js       overlay, picking, axes reference, message bridge
  devtools page  →  Elements sidebar pane
  popup/            toolbar popup
  panel/            shared DevTools and side-panel UI
```

## Limitations

- Closed shadow contents are unsupported. Events can expose only the host. Where Chromium can identify that host the panel warns explicitly, and the picker never traverses closed contents. Cross-origin frames may receive their own content script, but top-page traversal and complete frame paths require same-origin access. XPath cannot target nodes inside a shadow root.
- Playwright role, name, and text matching is a local DOM approximation, not the full ARIA algorithm or Playwright's actionability model. Counts can differ from a real Playwright run.
- Java and C# Playwright option objects are best-effort translations, not compiler-checked output. Regex role output assumes the right `Pattern` / `Regex` import.
- Action testing runs in one matching frame and cannot reach cross-origin frames or closed shadow roots. It is best-effort when a control is hidden, disabled, or not typable.
- Batch healing accepts pasted lines and exports JSON/CSV, but does not import spreadsheets. Repair suggestions are heuristic when a selector cannot be normalized. A fix is shown only after it re-validates as unique.
- Saved locators are a lightweight list, not an editable multi-column POM grid, and there is no XLS import or export.
- Local regex support is deliberately limited to patterns up to 256 characters with no lookarounds, backreferences or quantified groups. One quantified atom is supported in start-anchored patterns without alternation or multiline mode. Use literal strings for broader compatibility.
- Saved imports accept up to 500 entries per file, 2 MiB per file and 8,192 characters per field. Playwright page-object exports reject unsupported executable expressions.

## Contributing

Bug reports and pull requests are welcome, especially around locator accuracy, Playwright parity, and tests.

1. Fork the repository and create a branch.
2. Load the unpacked folder in Chrome and keep the relevant unit or e2e coverage up to date.
3. Run `npm test` before you open a pull request.

Please do not add a build step, TypeScript, or remote network calls to the extension itself.

## Privacy and permissions

DOM Inspector loads scripts on permitted sites and frames at document start. Restrict site access in Chrome if needed. The latest pick and full URL are cached per tab for the session. Optional history is off by default. Enabling it keeps up to 12 recent locators across tabs per session until disabled. Clearing history leaves the latest pick and saved locators intact. The URL filter checks selected patterns only. Private labels, encoded URLs, IDs and access tokens can still appear inside locators.

Starring a locator stores its full page URL locally. Check URLs, selectors and exports for sensitive information. See the [privacy notice](PRIVACY.md) for permissions, retention, deletion and page actions.

## License

Released under the [MIT License](LICENSE). Copyright (c) 2026 Sekh Nasir.
