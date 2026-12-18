# DOM Inspector and SelectorsHub on the same page

**Decision** — Keep the release gate open. Both extensions handled the core lab queries. There was an important difference on duplicate controls. The comparison does not establish a market ranking or complete feature parity.

## Locator Gauntlet rematch

[Run the separate 100-challenge site](tests/gauntlet/README.md) over loopback HTTP. [The automated tests](tests/e2e/gauntlet-interactions.spec.js) compare Playwright references and DOM Inspector highlights and exercise interaction changes. The local comparison used separate disposable profiles inside a network namespace without external connectivity. Version and UI details follow below. The marketing site and test site have no links to each other.

| Panel verification | DOM Inspector | SelectorsHub |
|---|---:|---:|
| Base queries with targets | 93/93 | 93/93 |
| Base queries expecting no targets | 7/7 | 7/7 |
| Same seven after triggering the controls | 7/7 | 7/7 |
| Additional Playwright expressions | 6/6 | 3/6 |
| Total | 113/113 | 110/113 |

The extra expressions were deliberately selected, including known parser hazards. Real Playwright verified their intended nodes. Both tools handled the Airport label, scoped Edit r02 role and duplicate-ID locator. The other three each expected one target.

| Query | DOM Inspector | SelectorsHub |
|---|---|---|
| `page.getByText("Example .getByRole('heading')", { exact: true })` | Intended button | 36 matches including headings |
| `page.getByText("Example .filter({hasText: 'hello'})", { exact: true })` | Intended button | Zero |
| `page.getByRole('combobox', { name: 'City', exact: true })` | City widget | City widget and native City suggestion field |

For each panel query a separate control was highlighted first to displace old results. The check required a parsed count, an unchanged live expectation and the matching set of node references in accessible documents and open roots. The observation used inline outlines or the comparison tool’s marker attributes and a timing delay. A marker on a hidden element can count without a visible outline. The results repeated on two passes, one before and one after the picker focus fix. UI timing and marker conventions remain limitations.

**Picking.** The first candidates in ten shared picks from each panel all resolved to the expected nodes in real Playwright, including a nested open root inside two frames. Both edit candidates followed r02 to the final page after reordering. DOM Inspector initially selected a section when a combobox closed on blur. The picker now suppresses primary press focus changes. Three repeats hit the switch, and an automated check confirms a suggestion can be picked without choosing it. DOM Inspector also picked directly disabled and fieldset-disabled inputs. The comparison panel retained the previous locator during the disabled attempt and showed the default body locator on a fresh run until the enabled control was picked. This observation does not establish a product-wide limitation.

## Reproduce the setup

Serve [the nine-card lab](tests/lab/index.html) with `python3 -m http.server 8765 --bind 127.0.0.1 --directory tests/lab` and visit [the local page](http://127.0.0.1:8765/). The fixture includes its expected selectors. Reload it between independent runs. No real customer data is necessary. Use separate disposable profiles for the two products. Use the panel's picker and tester on the same target. Check which element each generated locator selects, including the record that owns it.

The hands-on comparison used sandboxed Chromium 159.0.8154.6, Playwright 1.65.1, separate temporary profiles and one loopback origin. Browser traffic was restricted using an unavailable proxy for non-loopback destinations and a Playwright route blocking off-lab HTTP(S) requests. These controls are not an OS network boundary. The panels were opened at their extension URLs with the lab tab active. This exercises the actual extension UI and content scripts but does not certify Chrome's native docking or toolbar behavior.

DOM Inspector was the unfrozen 1.1.0 working tree. SelectorsHub was the [Chrome Web Store package](https://chromewebstore.google.com/detail/selectorshub/ndgimibanhlabgdgjcpbbndiehljcpfh), version 5.9.1, loaded unpacked after verifying the CRX3 developer signature and extension ID. Download SHA-256 was `9a7a736f50d1743ab44a934aea10bed085b472b008ddce8d9ceb622efe1c577e`. No third-party code or assets are included here. No account was used. Network-dependent features may differ in a normal session.

## Side-by-side observations

The table distinguishes the live panel comparison from subsequent DOM Inspector regression tests. Each row describes the specific example tried. No score is extrapolated to other sites.

| Exercise | DOM Inspector | SelectorsHub |
|---|---|---|
| Email and Save profile | Email CSS and XPath each counted one. Playwright offered an exact textbox name and the save test ID. | Email CSS and XPath each counted one. Playwright offered a named textbox and the save test ID. |
| Pick the second Review button | The first candidate used the unique record attribute. Real Playwright resolved Beta before and after swapping the rows on three repeats. | First listed Playwright candidate used a text filter and first(). Real Playwright resolved Alpha. This ordering recurred on three repeat picks. A last() alternative and correctly scoped standard CSS were also available. |
| Explicit duplicates | Two for the pair and one for the Beta-specific selector. | Same counts. |
| SVG | Clicking the center hit the inner path. The SVG query counted one. | Same path pick and one SVG match. |
| Open root in iframe | Shadow CSS and explicit frameLocator role query each counted one. Picker generated a frame chain. | Same counts and frame chain. Clicking a heading afterward left the frame result in place. |
| Click inside the closed host | Host captured with an explicit warning about inaccessible contents. | Host locators appeared without an explicit closed-root warning in this panel run. The earlier user observation on a different demo differed. Neither result establishes access to closed internals. |
| Toast and dynamic details | Automated lab checks saw the toast appear then disappear and the details panel change 0 → 1 → 0. A separate test exercises the visibility watch. | Tester saw 1 then 0 for each after opening and closing or waiting. |
| Quoted value and punctuation | Escaped the quoted test ID. Escaped CSS ID matched one. | Offered a role for the quoted button. Escaped CSS ID matched one. |
| Missing ID and malformed bracket | Zero for the missing ID. Invalid CSS diagnostic for the bracket. | Zero for the missing ID. Missing closing bracket diagnostic in Playwright mode. |
| Attribute and driver template | Custom name with ID excluded generated an email name selector. CSS driver template escaped internal quotes. | Name preference generated a name selector. Code mode wrapped CSS and XPath in driver calls. |
| Test ID and version | Generated getByTestId for data-qa. Target 1.27–1.48 disabled the ARIA assertion. | Generated getByTestId for data-qa. Before 1.49 disabled the ARIA assertion. A newer version band also covers within(). |
| XPath script | Repeated h1, button and missing queries grouped with source lines and counts 1, 8, 0. | Four rows in input order with counts 1, 8, 1, 0. |
| Healing | One healthy, one multiple, one broken. Offered a separately labeled first-match suggestion and repaired the typo to the email ID. | Same three classifications. Suggested the email textbox role for the typo and requested inspection for duplicates. |
| Four Selenium conversions | Direct conversions counted 1, 8, 1, 1. Unique cases offered alternatives. A later regression fixed zero-count wording. | Same counts. Unique cases offered role alternatives. |
| Page object scan | New scan added ten structural fields. The browser regression checked every exported path against its intended control. The optional nested scan included the eleventh field inside the frame and open root. JavaScript, TypeScript, CSV and XLSX output. | Scan returned ten fields and a TypeScript class with readable names and role locators. |
| Steps and ARIA | New row shortcut and generated fill step verified by automation. The Beta button's generated snapshot passed Playwright's assertion. | A row action added a fill step to a generated test with the current URL. The ARIA tool exposed YAML and an assertion. |
| Friction | No login, ads, paywall or remote service required. Starting URL is optional and manually supplied. | The tested local tasks worked without signing in. The panel showed login, upgrade and ad-removal links. |

### Why a count of one was insufficient

On the lab's Beta record, the first listed SelectorsHub Playwright expression was `page.locator('button').filter({ hasText: 'Review' }).first()`. The other record comes first. DOM Inspector returned `page.locator('[data-record="beta"] > button')`. Both returned one. Checking the matching button's parent data-record distinguished Alpha from Beta. This comparison concerns candidate order, not a claim that every suggested alternative was wrong.

## Open evidence and implementation gaps

- [Browser lab](tests/e2e/lab.spec.js) verifies DOM Inspector only. Competitor observations were interactive and are not rerun in CI. No controlled speed or usability study was conducted.
- Structural scan paths can break after reordering. Scan checks up to 100 controls. Optional nested scanning checks up to 20 frames and skips inaccessible trees. The discovery budget is 15,000 elements. XLSX import and a full spreadsheet editor remain open.
- The visibility watch samples periodically and cannot pause scripts. The Playwright interpreter covers a bounded subset. The new within support is tester-only. Language conversions and ARIA previews remain estimates. Browser actions fail closed on unverifiable cross-origin paths.
- No direct two-product MCP, entire language matrix, mixed-origin, live-site corpus, OS network audit, signed update, Brave, minimum Chrome, screen reader or store installation comparison was completed. See [the wider matrix](WORKFLOW-AUDIT.md) and [release checks](RELEASE.md).
- Public source and a website do not establish Chrome Web Store approval. Search indexing and AI citations cannot be guaranteed.

## Recheck the DOM Inspector measurements

The synthetic lab HTML used in both profiles has SHA-256 `f8c68e892b4925034d53a619f897346c94b09462f23ef804f2bf2f0f00af92b3`. The test package used for the post-change checks has SHA-256 `1429ea7d8fc417da25a068755da8bb25411bf7e909a5cdaedc41e5a4128b7e9a`. This is a local test build, not an approved release. All 33 runtime files were byte-compared against source. No third-party extension, fixture, dependency tree, website or MCP server was bundled.

Use a disposable sandbox-capable machine with the project dependencies, Playwright Chromium and unzip available. These checks do not contact the comparison product.

```sh
npm run test:unit
npm run test:mcp
npm run package:extension
sha256sum dist/dom-inspector-1.1.0.zip
DI_REVIEW_ZIP="$PWD/dist/dom-inspector-1.1.0.zip" ./node_modules/.bin/playwright test
```

The regular browser suite opens the working copy for most cases. [The restart test](tests/e2e/package.spec.js) loads the actual ZIP and checks [40 locator expressions and three rejection cases](tests/e2e/locator-matrix.js) against real Playwright and highlighted IDs. The rematch loaded the byte-checked extracted package for the side-by-side panel runs. The checked TypeScript class was additionally exercised after stripping types in Node. Full TypeScript compiler verification remains open.

Earlier runs caught an ARIA assertion using a matcher outside the Playwright runner, a settings test that read before initialization, zero matches reported as an error during conversion, an ambiguous action diagnostic, and a lab test that left an edited element ID for the next test. The revised tests check both storage and restored controls, use a real Playwright assertion in the browser suite, and restore the lab before each case.

The final run passed 368 unit tests, 112 browser tests and 31 MCP tests. The separate comparison is excluded from the total of 511. The working copy used the existing dependency installation with Node 24.22.3 and Chromium sandboxing enabled. No store submission, push or deployment was performed.
