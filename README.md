# DOM Inspector

DOM Inspector is a Chrome extension that generates CSS selectors, XPath expressions, and locators for Playwright, Selenium, and Cypress.

Pick an element to see how many elements each locator matches on the live page. You can copy a unique match into your test or check an existing locator and try to repair it if the page has changed.

## Get started

1. [Download the ZIP](https://github.com/imshaiknasir/dom-inspector/archive/refs/heads/master.zip) and extract it, or clone the repository.
2. In Chrome 116 or later, open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the folder containing `manifest.json`. No build is required.
4. Open a regular web page, click **DOM Inspector** in Chrome’s Extensions menu, and select **Open panel**.
5. Click **Pick element**, then click an element on the page. Copy a locator with one match.

## MCP server

The local Model Context Protocol (MCP) server lets coding agents list interactive elements and generate, verify, or repair locators for a URL or HTML snippet. It runs Chromium through Playwright independently of the Chrome extension.

With Node.js 20 or later installed, run these commands from the repository root.

```sh
npm ci
npm run install:browsers
```

Configure your MCP client to launch the server over stdio. Use `node` as the command and the absolute path to `mcp/server.js` as its only argument.

## License

[MIT](LICENSE)
