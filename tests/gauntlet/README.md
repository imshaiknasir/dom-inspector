# Locator Gauntlet

This stand-alone, synthetic website has seven test stations and 100 predefined locator checks. Serve this directory over loopback HTTP from a disposable profile. Opening the file directly can prevent the frame tests from working.

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

Open [the local bench](http://127.0.0.1:8765/). Use synthetic data only. Do not choose a private file or use a personal password. There is no submission backend. The fixtures include deliberate HTML and accessibility problems, such as duplicate IDs, hidden labels and misleading controls.

## Two ways to compare tools

1. **Blind picking.** Leave the answer key closed. Record which control you clicked, the first candidate as displayed, its claimed count and the actual node returned by your framework. Record working alternatives separately. Repeat after changing the page.
2. **Tester accuracy.** Open the answer key, select a challenge and copy the locator. Enter exactly the same query into both testers. Compare the count with the expected count and all highlighted nodes with the expected nodes. Clear the key outlines between checks. The teal mark uses an animation and can be invisible on hidden elements or clipped inside frames. Use DOM identity checks when visual inspection is insufficient. The key never reads either extension's internal state.

Use separate fresh browser profiles, matching viewport and browser version. Reset between independent runs. Count a test as inconclusive if the input, URL, active frame, or target state changed during observation. Never treat an error or no response as a zero count.

## Interaction course

| Station | Challenge |
| --- | --- |
| Forms | Change the multiple select and checkbox group, repair the invalid field, reset, try a disabled fieldset, a datalist and a label containing quotes. Exercise the file chooser with an empty synthetic file only. |
| Grid | Pick Edit in row r02. Move the second record to the end. The original locator should miss on page one, then find r02 on page five. Hide the team column and edit the record. Check again after filtering. |
| Widgets | Type P in City, navigate suggestions with the arrows, then pick an option while its list is open. Try the Airport list with the same prefix. Change tabs, selected color, tree, mixed checkbox, switch and menu by keyboard. |
| Mutations | Replace a node with an identical ID. Compare the old and new object identities. Race a slow request against a fast one. Open the dialog, compare Confirm with the hidden decoy, and try the popover. |
| Boundaries | Cross two frames inside open roots, inspect slotted content and namespace elements. A host match does not imply inspection of closed internals. The opaque frame case checks the embedding element. |
| Input lab | Drag the token or press Enter, edit rich content, draw on canvas, scroll and resize. Canvas pixels and native media controls are not necessarily separate DOM elements. |
| Decoys | Distinguish duplicate IDs, composed and decomposed accents, Arabic and Japanese, quoted attributes, method-like literal text and repeated navigation. |

Seven queries are intentionally empty on reset. **Show transient control** exposes one for 1.8 seconds. **Open dialog** exposes two until dismissed. **Toggle popover** exposes two. **Start fast render** exposes one after the delay. Moving the token to the destination exposes one. Check each in both states. Select a query before opening a modal.

A selector test and a picker test exercise different behaviors. The 100 cases are neither an exhaustive list of web interactions nor a score for an extension's overall quality. Browser chrome, OS dialogs and inaccessible trees are outside this page's node checks.
