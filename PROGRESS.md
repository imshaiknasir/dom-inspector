# Progress

See the [hands-on comparison](COMPARISON.md) and [wider coverage matrix](WORKFLOW-AUDIT.md). Status below describes implementation scope. The comparison report distinguishes measured results from open release checks.

Clean-room MV3 build. Legend: **done**, **partial**, **todo**, **n/a** (deliberately
not shipped). See RELEASE.md for verification before publication.

## Surfaces and layout

| Feature | Status | Notes |
|---|---|---|
| MV3 shell (worker, content scripts, DevTools page) | done | `manifest.json`, `src/background.js`, `src/devtools/` |
| DevTools Elements sidebar pane | done | `createSidebarPane` → `panel/panel.html` |
| Chrome side panel | done | same panel; the toolbar popup opens it (the icon itself opens the popup) |
| Toolbar action popup (pick, panel, healing, recent, copy) | done | `src/popup/*`; `action.default_popup` in manifest |
| Recent pick history in popup | done | opt-in session list of up to 12 distinct locators across tabs, with **Show all** and **Clear**. Pending browser verification |
| Popup keyboard shortcuts | done | `P` pick, `O` open, `H` healing, `R` refresh, `T` test best, `C` copy last |
| Shared panel for both surfaces | done | `src/panel/*`; detects `chrome.devtools` |
| Element information card | done | tag, id, classes, role, accessible name, text, visibility, URL, frame/shadow context |
| Locator diff since previous pick | done | collapsible added/removed/count-change summary for the same URL |
| Light/dark theme | done | `prefers-color-scheme` and responsive CSS |
| Narrow side-panel layout | done | verified at 300–430 px; per-row actions wrap |

## Picking

| Feature | Status | Notes |
|---|---|---|
| Hover overlay and click to pick | done | `content/picker.js` |
| Cancel with Stop / `Esc` | done | panel button + key handling |
| Continuous picking mode | done | panel toggle sends `continuous: true` |
| Picks inside open shadow roots and same-origin iframes | done | all-frame content scripts; payload carries chain |
| Closed shadow root / cross-origin iframe message | partial | host-only warning where detectable, no closed-root traversal |
| Restore last picked element | done | `DI_GET_LAST` + `chrome.storage.session` fallback |
| Context-menu pick and copy-best actions | done | worker context menus + content bridge |

## Locator generation

| SelectorsHub row / family | Status | Notes |
|---|---|---|
| CSS — id, tag+id, attributes, classes, path | done | ranked, escaped, dynamic values filtered |
| CSS — unique gate and counts | done | every candidate counted in its root |
| CSS — parent-id / ancestor / absolute nth path | done | `css.js` |
| Relative XPath — attributes | done | id, test ids, name, aria-label, placeholder, title, alt, role, type, value |
| Relative XPath — text/contains/starts-with/own text | done | `xpath.js` |
| Absolute XPath | done | `/html[1]/body[1]/…[n]` |
| Index XPath / `(expr)[n]` | done | position retained in panel |
| Axes XPath (parent/child/ancestor/descendant/following/preceding/sibling) | done | engine + panel Axes ref flow and reference chip |
| XPath in shadow DOM | n/a | explicitly unavailable, same as browsers |
| SVG XPath (`local-name()` / `name()`) | done | engine |
| Iframe/frame chain | done | context badge, frame list, `frameLocator`, Selenium switch |
| testRigor path | done | `formats.js`; displayed in the panel format rows |
| Playwright test-id / role / label / placeholder | done | exact + regex role names |
| Playwright text / alt / title / CSS / ID | done | plus `:visible`, `:has-text`, `:text-is`, `:text` |
| Playwright nth/first/last fallback | done | `.nth()` fallback when nothing is unique |
| Playwright `frameLocator` chains | done | generated inside same-origin frames |
| Playwright language conversion (JS/Python/Java/C#) | partial | restricted literal chains only; unsupported forms reported, and output needs target toolchain and regex-dialect checks |
| Selenium id/name/className/tagName/linkText/partialLinkText | done | rendered as `By.*` with counts |
| Selenium cssSelector/xpath values | done | `By.cssSelector` / `By.xpath` |
| Cypress `cy.get` / `cy.xpath` | done | `formats.js` |
| JS path and jQuery | done | `document.querySelector`, `$()` |
| Selenium frame-switch / shadow-root snippets | done | `formats.js` |
| Driver command templates + presets | done | panel template with `{selector}` and legacy `cssvalue`/`xpathvalue`, quote-aware escaping |

## Panel / UX

| Feature | Status | Notes |
|---|---|---|
| Locator rows with strategy + count + unique/no-match state | done | colour-coded badges |
| Per-row copy | done | Clipboard API + `execCommand` fallback |
| Per-row Test / highlight | done | shared validator engine |
| Per-row Edit into tester | done | loads the raw test value |
| Per-row Save (star) | done | deduped by type+raw value |
| Copy one section / copy all visible | done | respects filter and unique-only |
| Filter locators; unique-only mode | done | instant row re-render; `Esc` clears the focused filter |
| Collapse/expand sections; persisted | done | every card (selected element, locators, tester, healing, saved) collapses from its header; state in `chrome.storage.local` |
| Export all locators to JSON | done | includes element, counts, raw values, saved list |
| Saved locator names editable | done | lightweight POM/list |
| Saved locator reorder | done | up/down controls; order drives POM method order |
| Saved locator filter | done | name/type/value/URL filter; source URL shown on each row; empty-state feedback; `Esc` clears it |
| Re-check saved locators | done | re-tests testable saved values on their source page, updates counts, shows per-row errors, and skips snippets and other-page entries |
| Saved locator repair | done | per-row **Fix** on a broken saved entry uses the repair engine, only keeps a replacement verified as unique, and refuses entries from another page |
| Saved locator import / export | done | JSON/CSV import with dedupe + JSON/CSV export |
| Saved locators → Playwright POM snippet | done | `POM` downloads a `PageLocators` class with testable saved entries; comment labels are sanitised |
| Saved locator delete / clear | done | confirm before clearing all |
| CSS and XPath attribute autocomplete | done | selection-scoped value and name suggestions, keyboard and pointer input |
| Editable locator tester with live count | done | debounced, no highlight while typing |
| Test & highlight + clear | done | scrolls first match into view |
| Click / Hover / Type action tester | partial | best-effort via `chrome.scripting`; open roots + same-origin frames; CSS/XPath/getBy/locator chains/engines/modifiers/regex args and `:visible`; Playwright-aligned role, landmark, accessible-name and text rules |
| Playwright `await` toggle | done | JavaScript output only |
| Scroll DOM / show matching node | partial | tester re-resolves previous/next matches and scrolls to one, without a DevTools node reveal |
| Inspect transient matches | partial | optional 15-second watch reports samples, observed count changes and estimated visibility without pausing scripts; short changes can be missed |
| Attribute filter / row visibility checkboxes | partial | text + strategy filters (ID/attribute/class/text/path/semantic); custom CSS/XPath attribute lists, exclusions and optional attribute-free ranked rows |
| Batch/POM multi-column table, XLS import/export | partial | saved list with reorder + JSON/CSV import/export; recording table, bounded page scan, JavaScript and TypeScript classes, CSV and two-column XLSX export; no XLSX import or editable grid |
| Batch selector healing | done | paste lines, check counts, flag broken/non-unique, fix via repair engine with unique-candidate verification, JSON/CSV report |
| Fix-selector repair loop | done | `content/repair.js`; panel batch fix verifies every suggestion and tries unique CSS/XPath/Playwright candidates |
| Single-locator Fix in tester | done | **Fix** calls `DI_FIX`, replaces the input and re-validates/highlights |
| Page object recorder | done | panel-memory picks, table, copy, JavaScript/TypeScript and CSV/XLSX export |
| Test builder and Selenium converter | partial | Playwright row shortcuts, reorderable JS skeletons, custom test ID configuration and batch conversion of literal By calls, Python pairs and single-strategy FindBy annotations |
| ARIA snapshot | partial | role/name approximation with selected checked and pressed mixed states, disabled and expanded states, and version-gated assertion; not a complete accessibility tree |
| Bulk XPath maintenance | partial | static quoted expressions, source lines, some dynamic-template warnings and live counts |
| Ads / login / profile / premium gates | n/a | intentionally removed; everything is local |

Ancestor-data CSS paths use a unique eligible ancestor in the current root and bounded structural segments. Their stability is heuristic; exclusions and skip-attributes settings apply.

## Validation and messaging

| Feature | Status | Notes |
|---|---|---|
| Auto-detect CSS / XPath / Playwright | done | `validate.js` + panel live badge |
| Match counts for typed locators | done | top document with same-origin fallback or explicit aggregate |
| Parser error reporting | done | native CSS/XPath/engine errors |
| Highlight up to 500 matches, scroll first | done | `validate.highlight` |
| Multi-frame aggregate counts | partial | top document answers by default. Optional same-origin aggregate CSS/XPath in tester, automatic in batch, script checks and MCP verification. Explicit Playwright frame scope |
| Versioned message contract | partial | explicit `DI_*` messages; worker also caches last pick |
| Local-only storage | done | `di:panel:*`; saved locators persist locally, optional recent picks use session storage; no remote |

## Tests, docs and quality

| Item | Status | Notes |
|---|---|---|
| Unit suites (CSS/XPath/Playwright/formats/validate/util/manifest/panel) | done | run npm run test:unit |
| Panel contract tests | done | ids, duplicate ids and local scripts checked |
| Extension e2e suites | done | Chromium, including popup history, axes, tester Fix, action runner, collapsible cards, saved filter/re-check/reorder/repair, cross-page saved guards, CSV formula safety, POM export, JSON/CSV import, settings recovery and batch healing |
| Panel smoke test | done | headless Chrome with stubbed extension API |
| README with install, features, architecture, limits | done | this folder |
| No build step (plain JS/HTML/CSS) | done | no WASM, Rust, TypeScript or bundler |
| No copied SelectorsHub code/names/branding | done | clean-room implementation |

## Recent commit log (newest first)

See `git log` for the complete history. Recent work across the team:

- `0691e42` action-runner accessible names from roles and titles
- `72142ce` pin Playwright validation and accessible-name gaps
- `839c3df` action-runner roles for landmarks and inputs
- `39e6aae` exact data-test counts and real `:visible` counts
- `6885082` drop auto-count results after a newer pick
- `50b5365` popup history show-all e2e coverage
- `26667f7` picker listener cleanup and frame-scoped menu picks
- `88f96d1` nested shadow chains outermost-first
- `7b2f4d8` clarify saved-check summary when snippets are skipped
- `e340bb0` Playwright role/text counting cross-checks
- `7199da9` fix broken saved locators in place
- `5333336` harden POM comments and saved re-check persistence
- `dacca2e` lock saved and healing actions while a check runs
- `b5d67bc` record pick history and persist saved test results
- `3289353` keep saved tools disabled during a re-check
- `8f0e87e` saved tools disable when empty (e2e)
- `6121927` disable saved-locator actions when empty
- `b80521e` document filter clearing and refresh checklist
- `d1907c4` reorder saved locators among filtered rows
- `c63c412` describe popup history show-all behavior

## Next candidates

1. Editable POM fields and native spreadsheet import/export beyond CSV.
2. Per-row visibility controls.
3. Frame picker for building explicit Playwright chains.
4. Compare explicit frame chains to real Playwright without broadening action scope.

## Remaining workflow checks

Static findings in priority order. These are open items for future verification and implementation.

1. **Repair safety.** Panel fixes now require the same proposed node and withhold failed suggestions. Verify decoys, replacements and ambiguous proposals. Human review is still required for heuristic matches.
2. **Reuse across tools.** The live verifier accepts more Playwright expressions than the test builder and recorder. Preserve supported frame, scope and filter semantics across export, and explain unsupported expressions before generating code. Compare exported targets with the picked node.
3. **Conversion and maintenance.** The Selenium converter accepts a literal locator or supported wrapper. Accessible names can differ from link text. Generated Selenium steps have different waits and first-match behavior. Script extraction handles static strings and checks up to 500 distinct XPath expressions. Check the new source locations and skipped template warnings against comments and mixed scripts.
4. **Accessibility and editing.** The bounded role/name snapshot omits many states and some slotted content. Autocomplete is limited to attribute contexts in CSS and XPath. Compare snapshots with Playwright on stateful controls and keep suggestions scoped to the current selection.

Closed shadow contents remain inaccessible. Cross-origin frame boundaries require explicit diagnostics. These limitations apply independently of the extension's price or login requirements.
