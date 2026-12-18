# Tests

Plain Node test + Playwright. No TypeScript or build step.

## Sandbox requirement

The working candidate explicitly requests Chromium sandboxing for the MCP server, browser tests and icon renderer. Use a supported non-root host with the matching Playwright Chromium installation. A launch failure is a verification blocker. There is no insecure test switch.

After authorization, `node --test tests/mcp/browser-policy.test.js` checks launch selection and URL policy with browser doubles. `npm run test:mcp` also exercises the stdio client, three ephemeral loopback listeners, allowed origins, rejected inputs, offline HTML, blocked resources and redirected analysis. The redirect case checks result refusal, not zero traffic. Inspect [MCP security](../mcp/SECURITY.md) before testing. Verify actual Chromium sandbox status and observe outbound traffic separately.

## Commands

```bash
npm ci                     # Node 20+, unzip on PATH
npm run install:browsers   # once: downloads Playwright's Chromium
npm test                   # unit, extension e2e and MCP suites
npm run test:unit          # tests/*.test.js + tests/unit/*.test.js
npm run test:e2e           # tests/e2e/*.spec.js (Playwright test runner)
```

`DI_CHROME_PATH=/path/to/chrome` overrides the Chromium binary used by the
unit harness; without it the harness uses Playwright's bundled Chromium and
falls back to a system Chrome/Chromium if that download is missing. The e2e spec launches its own persistent context with
`channel: "chromium"` because unpacked MV3 extensions need `--load-extension`
and a user-data directory.

## Layout

- `fixture.html` — main page: ids, classes, table rows, open shadow root, iframe.
- `fixtures/escaping.html` — quotes, backslashes, colon and apostrophe ids.
- `fixtures/duplicates.html` — repeated text/classes and hidden siblings.
- `fixtures/aria.html` — labels, roles, table headers, media and form controls.
- `helpers/harness.js` — launches Chromium once per unit file, loads a fixture,
  and injects the generators in manifest order.
- `extras.test.js` — stability scores, Cypress shadow chains, regex roles,
  frameLocator/frame fallbacks and Playwright modifiers.
- `unit/` — CSS, XPath, Playwright, testRigor, Selenium/Cypress/JS, validation,
  utilities, manifest/popup/devtools contracts, service-worker routing, the
  repair loop (single, batch, same-origin frames), a stubbed picker-message
  bridge suite and a language/privacy guard
  (plain JS, no WASM/TypeScript, no remote requests). Every generated count is
  resolved against the live DOM. `playwright-semantics.test.js` cross-checks
  role/text counts against real Playwright locators.
- `e2e/extension.spec.js` — loads the unpacked extension over HTTP, checks the
  panel is error-free, drives the real picker (`DI_START` → mouse click), and
  verifies the cached payload for CSS, XPath, Playwright, Selenium, testRigor,
  shadow DOM, iframes and axes references. It also exercises right-click copy,
  the popup (last pick, saved list, history, shortcuts), panel filters/exports,
  the driver template, single-locator Fix, batch healing and JSON/POM exports,
  plus the background `DI_GET_LAST` cache.

- `e2e/dom-boundaries.spec.js` covers nested frames, open and closed shadow boundaries, SVG, cross-frame picker cleanup, tab switching, autocomplete and reload.
- `e2e/package.spec.js` builds and extracts the release archive, compares highlighted element IDs and counts with real Playwright for literal method names, scoped chains and repeated filters, then restarts Chromium with the same profile to check persistence.
- The panel workflow cases compare live matches to the picked DOM node, check stale responses after a new pick, and verify recorded page objects with reserved IDs, copy/download parity, a real Playwright ARIA snapshot assertion, custom test IDs, target versions, session history controls and Selenium XPath conversion and maintenance.
- `npm run test:mcp` runs the separate local server integration suite.

### Recheck a private review archive

Use an absolute path to a trusted DOM Inspector ZIP to test its exact bytes without rebuilding it.

```bash
DI_REVIEW_ZIP=/path/to/dom-inspector-1.1.0-review-3.zip npm run test:e2e -- tests/e2e/package.spec.js
```

The package test uses a local fixture, an isolated browser profile and the extension's Auto tester. Each of the 40 cases in `e2e/locator-matrix.js` pins fixture IDs, runs a real Playwright locator, and compares its count and IDs with the panel status and the orange outlines in every fixture frame. Three additional negative cases seed an existing highlight before checking for explicit rejection and cleared outlines. The test attaches `locator-matrix.json` to Playwright's test result. Leave `DI_REVIEW_ZIP` unset when testing the current source.

## Pending privacy verification for review 5

The following checks are prepared for a future authorized run. Do not reuse a previous review ZIP as evidence for the changed source.

- Run `node --test tests/unit/background.test.js tests/unit/manifest.test.js tests/unit/pick-summary.test.js` for legacy deletion, per-tab invalidation, exact permissions, locator minimization and URL-like candidate handling.
- Run `npm run test:e2e -- tests/e2e/extension.spec.js` for popup history, focus expiry, tab switching, returning during or after a pending lookup, a second write during request consumption, reset success and injected storage failures, upgrade cleanup, opt-in and disable, and cancel/accept when saving a URL containing a query and fragment.
- Run `npm test` for all unit, Chromium and MCP suites. Leave `DI_REVIEW_ZIP` unset to exercise a fresh package in the packaged-extension suite. Check session clearing versus persistent settings across restart, plus the existing locator identity matrix.
- Follow the [reviewer walkthrough](../RELEASE.md) for real toolbar handoff, simultaneous panels, permission denial, network inspection, upgrade, browser version and accessibility checks. Record results separately from review 3.

### Action dispatch regressions

After authorization, run the panel action unit file and the extension integration suite in the disposable sandbox-capable environment described above, followed by the complete suite. The browser tests pause real Chrome scripting calls at the probe, confirmation and final dispatch boundaries. Check the original and replacement nodes for events, including after a same-URL reload. Verify one iframe match is counted once, multiple CSS and XPath matches are refused, and switching browser tabs or windows cancels a pending action. Also exercise the actual side panel and DevTools in a headed browser with two windows. A synthetic panel tab alone cannot establish native focus behavior.

### Review 7 static additions awaiting execution

- Use both loopback ports in the extension suite. Verify visible, hidden and nested cross-origin controls receive no click. Confirm the same-origin control still works. Gate the final injection before Chrome receives it, then introduce a competing match or focus another window. Also exercise loss of the reply after a real click.
- Check Type interruption at focus, input and change, including replacement, new ambiguity, disconnection and the uninterrupted event order. Confirm that remaining events stop and the panel distinguishes partial and unknown outcomes.
- In the MCP suite check main plus child, child only, sibling documents, capped samples, explicit Playwright frame steps and failed repair verification. Keep the existing sandbox and externally enforced egress restrictions. Check the real Chrome side panel separately for internal message delivery and focus behavior.
