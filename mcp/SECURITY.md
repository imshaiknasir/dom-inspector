# Running DOM Inspector MCP with trusted development pages

The optional stdio server launches a browser on the **server host**. Only connect clients you trust and only supply pages and HTML you control. An agent can act on misleading page content. Treat returned text, attributes and URLs as data, never instructions. These controls apply to the MCP server. The Chrome extension has its own permissions and does not bundle the server.

## Chromium sandbox

Use a trusted Chromium installation and a non-root account on a host that supports the Chromium sandbox. In the inspected Playwright Core 1.65.1 source, the launch option defaults to false. The Chromium argument builder adds `--no-sandbox` unless `chromiumSandbox` is explicitly true. DOM Inspector requests `chromiumSandbox: true` on every launch. There is no supported unsafe override or retry without sandboxing.

The server tries the Playwright executable, then known Linux system installations when the launcher reports a missing executable. Setting `DI_CHROME_PATH` pins the server to that executable. Use only an operator-controlled binary and environment. A wrapper can change Chromium flags independently of this code. A sandbox startup failure requires fixing the environment. Check the browser installation, OS sandbox support and container policies. Do not add sandbox-disabling switches to make a failing environment pass.

A fresh browser context per call separates ordinary session state such as cookies. **It does not provide operating-system isolation.** Calls reuse a Chromium process. Neither the browser sandbox nor the request checks replace an independent filesystem and network boundary.

## Choose the smallest practical scope

Set `DI_MCP_ALLOWED_ORIGINS` in the server process environment, then restart the server. Tool arguments cannot expand the list.

| Setting | URL behavior |
| --- | --- |
| Unset | Allow HTTP(S) development pages on normalized `localhost`, `127.0.0.1` or `[::1]` on any port. Only the selected origin is allowed for routed requests in that call. |
| `http://127.0.0.1:5173,http://127.0.0.1:8080` | Allow these two origins for navigation and routed resources, for example a frontend and a local API. This replaces the default. |
| `https://app.example.test` | Allow this one HTTPS origin. Substitute a trusted development origin you control. |
| Empty string | Disable URL sources. Use the `html` input for standalone fixtures. |

Use explicit origins on shared machines. An unrestricted loopback port can expose unrelated admin services. Every configured origin is also a possible starting URL. The policy uses standard URL normalization, including default ports and numeric IP spellings. Wildcards, paths other than a trailing slash, query strings, fragments and user information are invalid in the configuration. Invalid entries fail closed.

**Migration from review 5.** Direct `file:` and `data:` navigation is disabled. For a standalone fixture pass its trusted markup as `html`. For linked files, use a dedicated loopback web server rooted only in a disposable fixture directory. Avoid exposing the repository, user folders or symlinks to private files. External sites now require explicit operator configuration. URL credentials are rejected. Never put secrets in URLs or markup.

## What the browser can still do

- HTML uses an offline browser context with routed network requests denied. Inline scripts still run. URL mode allows scripts and ordinary HTTP(S) requests to permitted origins, including requests that can change server state. Routed WebSockets follow the corresponding HTTP or HTTPS origin, including port. Service workers and automatic download acceptance are disabled. Apps relying on other origins, service workers or unrestricted network access may render differently.
- Playwright can follow redirects without a second route callback. The server checks the main page URL before analysis and again before returning results. **An unlisted destination may already have received traffic.** Subresource redirects, DNS resolution, browser background traffic and protocols outside routing are not reliably contained. Origin matching does not pin IP addresses. Use an externally enforced network policy to constrain outbound access, including internal services and metadata endpoints.
- Results and errors to the client may contain full URLs, element text, selector values and page details. Routine server error logs omit the underlying error message. Browser diagnostics, client logs and debug traces may still expose data. Do not supply credentials or personal information.
- For isolated verification use a disposable non-root environment with no secrets or private mounts, prepared browser and package dependencies, and loopback-only access for the synthetic test servers. Keep diagnostic files private. Test sandbox startup and inspect actual network activity independently before sign-off.
