# Extension release

Use this checklist to prepare a release. Packaging and testing do not publish the extension.

## Build and verify

- [ ] Review the change set and update the version in `manifest.json` (and `package.json` when appropriate). For an update, ensure the manifest version is greater than the published version.
- [ ] Run `npm ci`, install the Playwright Chromium browser with `npm run install:browsers` if needed, then run `npm test`. Resolve failures before packaging. The packaged-extension browser test also needs the `unzip` executable and permission to bind a loopback HTTP server.
- [ ] Run `npm run package:extension`. The result is `dist/dom-inspector-<manifest version>.zip`, with `manifest.json` at its root and `LICENSE` included. Identical source files produce identical archives.
- [ ] Inspect the archive and confirm all required runtime files are present. The explicit allowlist is in `scripts/package-extension.js`; add new extension assets there. The packaging tests check manifest and HTML references, but review dynamically referenced assets too. `dist/` is generated and ignored by Git.
- [ ] Extract the ZIP into a clean directory and load that directory through `chrome://extensions` in Developer mode. On an ordinary test site, open the panel, pick an element, generate and validate locators, check a batch of selectors, and exercise copy/export. Check the extension service worker and panel for errors. Confirm behavior on the minimum supported Chrome version as well as a current version.
- [ ] Record the version, archive checksum, test commands and results, browser versions, and any known limitations for the release. Keep these results with the release review.

## Final archive and Git history safety review

- [ ] Inspect the final ZIP's complete file list and contents against the runtime allowlist. Check for credentials, `.env` files, browser profiles, personal data, test artifacts, source maps and unexpected files; confirm the checksum matches the archive approved for distribution.
- [ ] Before making the repository public, review the full Git history across all branches and tags, including deleted and renamed files, for secrets, personal data, browser profiles and unintended artifacts. Check reachable history and any other refs intended for publication; current ignore rules do not remove tracked files or historical copies.
- [ ] If sensitive material is found, stop distribution, revoke or rotate exposed credentials, and coordinate removal from history and published copies before repeating the review. Record the scope, findings and resolution without recording the sensitive values.

## Chrome Web Store review

- [ ] Verify the listing's name, description, category, screenshots, promotional assets, support contact and links accurately describe this version. Use test pages and non-sensitive data in screenshots.
- [ ] Review each requested permission and host scope against the implementation and the permission explanations in [PRIVACY.md](PRIVACY.md). In particular, document why all-site access and all-frame content scripts are needed. Complete the store's permission and single-purpose justifications using the current code and behavior.
- [ ] Review the store's privacy disclosures against actual data access, processing, storage, sharing and deletion. Publish or update a privacy policy at an accessible URL if required for the listing, and verify that its claims match [PRIVACY.md](PRIVACY.md) and the release. Do not assume a prior disclosure remains accurate after changes.
- [ ] Inspect the packaged code and dependencies for remote code, unexpected network access and other behavior relevant to store policy. Keep evidence of the review, including any permission changes and their rationale. Separate the optional MCP server and developer tooling from the packaged extension when describing its behavior.
- [ ] Provide reviewer instructions for opening the panel and exercising the main features on a public test page. Include any necessary test account or access instructions through the store's supported review process; never put credentials in the package or public listing.
- [ ] Review the current Chrome Web Store policies and dashboard requirements before submission. Upload the reviewed ZIP through the developer dashboard only when ready; record its checksum and the submitted version. Submission and publication are separate manual decisions.

## Manual upgrade check

Use a disposable Chrome profile and non-sensitive test data. This supplements the automated packaged test, which checks persistence across a browser restart, not a version upgrade.

1. Extract the previous release into a stable directory, load it unpacked, and note its extension ID and version in `chrome://extensions`.
2. Change a recognizable setting and save a test locator. Restart Chrome and verify both are present.
3. Extract the new ZIP into a separate staging directory. Replace the contents of the original unpacked directory with the staged release while keeping the original directory path, then click **Reload** for the extension in `chrome://extensions`. Check that the extension ID is unchanged and the new version appears. If the ID changes, this is a fresh install and does not test migration.
4. Reopen the panel and verify the setting and saved locator remain usable. Exercise picking, validation and export on a test page, and inspect extension errors. Confirm expected session-only data is cleared where applicable.
5. Record the source and target versions, Chrome version, results and any migration issues. Test a real store-delivered update separately when a store test channel is available; unpacked reload does not reproduce the store's update mechanism.

## Review 5 source-only walkthrough

These instructions describe source changes after review 3. **No build or runtime verification has been performed for these changes.** The results below for review 3 apply only to its original ZIP. Use a separate folder and disposable profile when verification is authorized. Leave archived review builds intact.

1. No account, login, subscription, API key or setup service is required. With site access allowed, open [Example Domain](https://example.com/), click the toolbar icon, choose **Open panel**, then **Pick element** and click the heading. Expect a locator list. Enter `//h1` in **Test locator** and use **Test & highlight**. Verify the heading itself is highlighted. Try **Batch healing** with `//h1` and `//missing` on separate lines.
2. In the service worker's DevTools, inspect extension storage using `await chrome.storage.local.get(null)` and `await chrome.storage.session.get(null)`. Use synthetic data throughout. With defaults, expect a per-tab `di:lastPick:<tabId>` record with the URL and page-derived data. Expect no `di:panel:history` in either area. Check the Network panels for unexpected extension-originated traffic. Inspect a permitted page before a pick for early script registration.
3. Enable history under **Selector settings & privacy** and apply. Pick the heading and link. Check popup recent picks, then **Test**. Session history should hold at most 12 distinct records with only `at`, `type`, `value` and `count`. A consumed `di:panel:focus:<tabId>` disappears. A pending one contains only `target` and `at`. Switch tabs, navigate and close a tab. Check the correct per-tab records disappear and stale selectors are not inserted. Repeat while the DevTools pane and side panel are both open. The DevTools pane should leave popup requests for the side panel. Rapidly alternate **Test** and **Batch healing** and check the last request wins. Check first open and an already open panel separately. Verify that opening the side panel does not close the popup before it can write the request. If side panel opening fails, the standalone fallback must not prefill a selector from the previous tab.
4. Clear history, pick again and then disable history. Check that disabling removes the session list and subsequent picks leave it absent. Repeat while another panel is picking. Restart Chrome with the option enabled and verify the preference survives but prior session entries do not.
5. On a test page with a synthetic query and fragment such as `?token=sample#demo`, star a locator. Cancel first and check no save was added. Accept on a second attempt and check that the full URL is stored. Confirm that a different route is guarded. Review JSON/CSV output, then remove the saved entry and delete downloaded files separately.
6. Test restricted site access, including denial, reload and regrant. Check the context menu on a heading and the picker in an allowed child frame. With access denied the extension should not inspect the page. Verify keyboard navigation and accessible names at narrow widths. Check Chrome 116 and current Chrome. Report the versions and actual behavior.

### Review 5 checks awaiting isolated verification

- Use two permitted tabs in one window. Enter a locator and disposable action text in A, switch to B, enter different data, then return to A. Verify each switch leaves an empty tester with Auto selected unless the destination has a pending request. Confirm URL changes also clear the fields.
- Verify a fresh popup request for A while B is active never populates B. Return to A within 60 seconds to check delivery. Repeat after expiry and after navigating A. Check interrupted lookups, an open DevTools pane and a second window. The automated cases inject session records and do not validate actual popup delivery.
- With opt-in enabled, reset and inspect preferences, panel settings and history. A partial failure must name the affected operation. The automated storage failures use mocks. Verify successful persistence and deletion again after reopening.
- Actual toolbar delivery, native URL confirmation, Chrome site access restrictions and network behavior remain unverified. Require isolated browser evidence before sign-off. No runtime results from review 3 transfer to this snapshot.

### Disclosure worksheet

The single purpose is to help users find and maintain browser automation locators. For each dashboard category evaluate website content, full URLs and visited page context, interaction targets and entered text. Content can incidentally include identifiers, communications or authentication material. Describe local processing, retention and deletion using [PRIVACY.md](PRIVACY.md). The extension does not upload this material to a developer service, sell it, use it for ads or run remote code. Distinguish clipboard and file exports, user-triggered website actions and the separately operated MCP client. Check the current store definitions of collection and transfers before answering. Local processing alone does not justify a blanket claim of no data access.

Justify each manifest grant using the permission table in the notice. The redundant `activeTab` grant was removed. Standing host access remains broad because the context-menu target must be known before the command and the panel can operate across tabs and frames. Review whether an explicit per-origin enablement flow is preferable before submission. Confirm the public privacy URL, support contact, dashboard disclosures and reviewer instructions before publication.

For an upgrade check, seed the earlier profile with dummy history, a pending popup request, batch text, a saved locator and a setting. Verify removal of legacy local history and focus on update, removal of Web Storage copies and old batch text on panel open, and no opt-in from the old `history` setting. Confirm the saved locator and unrelated settings survive. An unpacked refresh cannot establish signed upgrade behavior.

## 1.1.0 review build 3 (historical evidence only)

This is a local release candidate. The selected orange-pointer and cyan-brackets icon is unchanged from the first review ZIP. The existing MIT license, permissions, host scope and default MV3 content security policy are unchanged.

| Check | Evidence |
| --- | --- |
| Full suite | `npm test` passed all 306 unit tests, 62 Chromium integration tests and 19 MCP tests. No skipped tests or outstanding TODO cases. |
| Archive SHA-256 | `af882c451c753839a0c104de80bfb842a28ea7f89e14a4579ed6f63647acaad3` |
| Packaging | `npm run package:extension` and `unzip -t dist/dom-inspector-1.1.0.zip`. The 32 entries cover the manifest, runtime, PNGs and license. No MCP server, dependencies, test data or browser profiles are included. |
| Browser | Playwright Chromium 159.0.8154.6 on Linux. The archive smoke test extracts the ZIP, launches the extension in a temporary profile, validates a locator and checks a setting after restart. |
| Locator identity | The packaged Auto tester compares highlighted IDs and counts with Playwright 1.65.1 for 40 local cases, including method-like literals, grouped locators, external labels, nested filters and same-origin frames. Three rejection checks verify that prior highlights are cleared. These checks run within the package integration test. |
| Unpacked upgrade (first review build) | A separate profile loaded the 1.0.0 checkout followed by the 1.1.0 working tree at the same path. Reload through the Extensions page preserved the ID, saved locator and settings. The popup stayed configured. A pick succeeded, a history API URL change cleared it, and a second tab had no selection. |
| Frame comparison | On the live shadow-in-iframe demo, two copies of the frame were present, one hidden. The two `#tea` and two `#pizza` matches were distinct. The unique candidates for the selected copy resolved in real Playwright. The closed-root check concerns only the `#jest` host. Live pages can change, so the automated suite uses local fixtures. |
| Interface | Populated Chromium panels were checked at 320, 400 and 800 CSS pixels. The toolbar and store icons were checked at native sizes. Keyboard autocomplete, tab restoration, navigation, clipboard payloads and downloaded classes have browser regression coverage. |

Before distribution, complete the store checklist above. Chrome 116, a signed store upgrade, Brave, full screen-reader testing and cross-origin frame coverage still need independent verification. Same-URL application changes may require a new pick. Generated tests, snapshots and repairs should be reviewed against the application.
