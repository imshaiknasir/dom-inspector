# DOM Inspector privacy notice

DOM Inspector is a free, MIT-licensed extension for inspecting elements and creating, checking and maintaining automation locators. No account is required. The extension has no analytics, advertising, remote scripts, external AI service or developer-operated data endpoint. It processes inspected content locally and does not sell data, send it to the developer or synchronize it through Chrome Sync.

## What the extension can see

On permitted sites, bundled content scripts and overlay styles load at document start in matching frames, including eligible blank frames. This happens **before you invoke the picker**. The isolated script reads its document URL and extension preferences, registers message handlers and remembers the last right-clicked DOM node in memory for context-menu copy. After the hide-menus preference loads, the script clears the prior right-click target and skips recording new ones while hidden. This toggle does not revoke permissions or prevent injection. It attaches picker mouse, click, key and scroll listeners when picking starts. It does not maintain a log of every visited page or keystroke.

A pick can read the full page and frame URLs, attributes, text, accessible names, roles, visibility and surrounding document structure. This can include private communications, personal identifiers and tokens. It sends an extension-internal message with generated selectors, frame and shadow details, element information, suggestions, an HTML excerpt and a role/name snapshot. The worker caches the latest pick. Open panels filter by tab. Reference picking and comparisons can also keep previous element information in memory.

The HTML excerpt masks some attribute values and omits some contents. Autocomplete also filters some attributes. **Neither is a guarantee of secrecy.** Locators, ARIA names, text, paths and URLs can expose sensitive information. Avoid private pages, secrets and sensitive test IDs. Chrome site access controls can restrict the sites where the extension runs. Reload the page after changing access. Some tools may become unavailable.

## Retention and deletion

| Data | Location and lifetime | Controls |
| --- | --- | --- |
| Latest pick, including full URLs and previews | Chrome extension session storage, one record per tab, even with recent history off. The worker checks the top URL before restoring. | Another pick replaces it. Tab close, page loading or URL change requests deletion. Same-URL DOM updates may leave it stale. Restart Chrome to clear session storage. |
| Recent picks | Off by default, including upgrades from the old history option. Opting in persists a preference. Each browser session can hold up to 12 distinct panel picks across tabs in session storage. Each entry has one locator, type, count and timestamp. There are no separate URL, element text or name fields. Common URL patterns and very long selectors are skipped, but locator text can still contain secrets. | In **Selector settings & privacy**, uncheck the option and apply, or reset settings, to disable and clear. **Clear history** and the popup's **Clear** remove entries without disabling future recording. Clearing history leaves the latest pick and saved locators intact. |
| Popup request | Session storage keyed by tab ID, containing just the destination tool and timestamp. Test retrieves the current pick separately. | The side panel checks for pending requests on activation. Switching away during lookup leaves a request for its originating tab. A newer pick during lookup supersedes the old result. Requests older than 60 seconds or dated in the future are discarded when checked. Unread requests can remain until read, navigation, tab close or session end. There is no deletion timer. |
| Settings and explicit saves/imports | Chrome extension local storage across restarts. The panel can fall back to extension-origin Web Storage. Includes driver templates, preferences, locator values, names, full source URLs, timestamps, counts and errors. | Reset settings separately from deleting individual entries or using **Saved locators → Clear**. Starring warns before saving URLs with a query, fragment or user information. Imports and existing records can already contain full URLs. Page matching uses the query and fragment to distinguish routes. |
| Pasted scripts, tester input, typed action values, recordings and generated tests | Panel memory. Some drafts and recordings survive navigation while the panel remains open. | Clear the tool or close the panel. Saving a locator, copying or exporting creates separate copies. |

**History filtering is not secret detection.** The recent-pick list skips locator candidates longer than 1,024 JavaScript string units and selected URL-like spellings such as a scheme followed by `://`, a protocol-relative domain, `www.` or a query parameter with `=`. Another candidate may be selected instead. Encoded or escaped URLs, paths, fragments, arbitrary tokens, email addresses, private labels and IDs can survive. These checks do not sanitize the latest pick, explicit saves, exports or clipboard. Leave history disabled when inspecting sensitive content.

Changing tabs in the panel's window, loading a page or changing its URL clears the tester locator, locator type selection and text-to-type field. This includes manual drafts. Returning can restore the tab's last selection and a pending **Test** request can refill the locator. Other tools such as the test builder can retain panel drafts.

**Reset** reports failed preference writes, panel settings writes and session history cleanup separately. If the preference write fails, history may remain enabled elsewhere or after reopening. Retry after restoring storage access. If clearing history fails, restart Chrome to discard session entries. A restart does not disable a saved opt-in.

On install or update, the worker requests removal of old local history and popup requests. Opening the panel removes legacy Web Storage copies and clears previously persisted batch input from readable panel settings. Existing explicit saves remain. Cleanup is best effort if storage is inaccessible. Uninstalling removes extension storage. Local storage is not a secret vault. Chrome allows the extension's own isolated content scripts access to extension local storage by default. The bundled content code reads selector preferences. Ordinary page scripts do not get that API.

## Actions and exports

Repair verification keeps one random proposal ID and a weak reference to its proposed DOM node in the isolated world until the next proposal or document teardown. Neither is saved to disk by this feature. The recorder CSV omits the separate source URL, though locator values can still contain sensitive data. ARIA previews may now include positive checked, pressed or expanded states.

An optional 15-second watch repeats the current locator query locally and keeps numeric count and visibility summaries in the panel. It does not save samples or record page changes. A content script holds up to 16 panel identifiers and sequence numbers in memory to reject stale highlight requests. The pick payload includes the configured test ID attribute name so a step can use the setting in effect at capture.

Action probes send the locator to the extension’s isolated world. A single pending action in the top document can hold the locator, page and owner URLs, a random identifier and a reference to the unique element in memory. It expires after ten seconds, with cleanup on consumption, replacement or a timer that the browser can delay. The panel sends text to type only on the final targeted Type request. The injected runner sends the random identifier in an internal authorization message. The panel checks the sending tab, frame and document, recounts CSS or XPath matches and verifies window focus. Cross-origin frame groups can contribute match counts but cannot receive a Type value or perform the action. This guard does not write to storage or mark the DOM. A missing response does not guarantee that the action was prevented.

Validation and repair examine the page. Highlighting changes the visible page. **Click**, **Hover** and **Type** interact with it and may trigger website requests, submissions or navigation. The site can observe those interactions and receive entered text. Use disposable test data. Copy commands write to the system clipboard. Downloads such as JSON, CSV and test code can expose full URLs, selectors and page content. Review them before running or sharing. Clear clipboard history and delete files separately.

## Chrome permissions

| Grant | Reason |
| --- | --- |
| Host access and script matches on `<all_urls>` | Support arbitrary permitted application sites, tab URL checks and scripts inside matching frames. Early capture of the right-click target allows copying from the context menu after it opens. An already-open panel can follow tabs and issue commands without another toolbar click. A temporary grant on one tab would not cover this workflow. Chrome restricts protected pages and file access. Cross-origin traversal and closed shadow contents remain limited. |
| `scripting` | Run packaged action probes, actions and repair helpers on the target page. |
| `storage` | Keep local preferences and saves and session-only pick and handoff records. |
| `sidePanel` | Open the inspection UI alongside the page. |
| `contextMenus` | Provide pick and copy commands for the clicked frame. |
| `clipboardWrite` | Write user-requested selectors and snippets, including from the context menu. No clipboard read permission is requested. |

No separate `activeTab`, `tabs`, browsing-history or downloads permission is requested. Broad host access still gives significant access to permitted sites.

The optional repository MCP server and development tests are outside the extension package. Use MCP only with trusted clients and inputs. The server requires Chromium sandboxing, rejects direct file and data URLs, loads pasted HTML offline and defaults to loopback HTTP(S) pages. The operator can set exact permitted origins. Page scripts can run, and redirects can contact other destinations. A browser context does not isolate the host. Full URLs, page details and errors can reach the client. Optional page and form objects include page metadata, field names or IDs and structural locators. Their entry generator does not read form values. See [MCP security and migration](mcp/SECURITY.md) for the trust boundary and external controls.

## Optional page scan and conversion

**Scan page** reads top-document control structure (optionally including open roots and up to 20 same-origin frames, with simple IDs in selectors), visibility, IDs and names when requested. It creates structural paths in the open panel. It omits a separate source URL and does not use editable values for naming. Identifiers can still be sensitive. A picked locator may use a short word-like data attribute from an ancestor. Name and value checks cannot guarantee that these labels contain no personal or confidential information. The recorder retains rows across page changes until cleared or closed.

Batch Selenium conversion sends locator queries to the inspected tab. A unique target can produce a suggested Playwright locator containing accessible text, test IDs or other attributes. Navigation clears the converter batch and results. Copying, exporting and saving create separate copies. The website and comparison lab are separate static files outside the extension package.
