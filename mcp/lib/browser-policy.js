'use strict';

// Only the operator chooses the executable and allowed origins. Neither is an
// MCP argument. Playwright disables sandboxing unless explicitly opted in.
const systemBrowsers = [
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser'
];

const launchChromium = async (chromium, executable = process.env.DI_CHROME_PATH) => {
  const candidates = executable ? [executable] : [undefined, ...systemBrowsers];
  for (const executablePath of candidates) {
    try {
      return await chromium.launch({
        headless: true,
        chromiumSandbox: true,
        args: ['--disable-dev-shm-usage'],
        ...(executablePath ? { executablePath } : {})
      });
    } catch (error) {
      // Only a missing binary warrants discovery of another installation.
      // Do not relay browser logs, paths or suggestions to turn off sandboxing.
      if (!/executable doesn't exist at/i.test(error.message)) {
        throw new Error('Sandboxed Chromium could not start. Use a non-root account and a host with Chromium sandbox support.');
      }
    }
  }
  throw new Error('Chromium executable missing. Install the matching Playwright browser or check DI_CHROME_PATH.');
};

class ToolInputError extends Error {}

const parseWebUrl = value => {
  if (typeof value !== 'string' || !/^https?:\/\/[^/?#]/i.test(value) || /[\\\x00-\x20\x7f]/.test(value)) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.username || url.password || url.hostname.includes('*')) return null;
  return url;
};

function configuredOrigins(setting) {
  if (setting === undefined) return null;
  if (!setting.trim()) return new Set(); // Explicit empty setting means HTML only.
  const origins = new Set();
  for (const part of setting.split(',')) {
    const value = part.trim();
    const url = parseWebUrl(value);
    if (!url || !/^https?:\/\/[^/?#@]+\/?$/i.test(value)) {
      throw new Error('Invalid DI_MCP_ALLOWED_ORIGINS. Use comma-separated HTTP(S) origins without paths or credentials.');
    }
    origins.add(url.origin);
  }
  return origins;
}

// A development server can serve live updates over the corresponding
// WebSocket origin. Never treat a socket URL as a page source.
function socketAllowed(policy, value) {
  return /^wss?:\/\//i.test(value) && policy.allows(value.replace(/^ws/i, 'http'));
}

const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);

function sourcePolicy(input, env = process.env) {
  const origins = configuredOrigins(env.DI_MCP_ALLOWED_ORIGINS);
  if (input.url === undefined) {
    return { offline: true, allows: () => false };
  }
  const target = parseWebUrl(input.url);
  if (!target || !(origins ? origins.has(target.origin) : loopback.has(target.hostname))) {
    throw new ToolInputError('URL rejected. Use an allowed HTTP(S) origin without credentials or supply trusted HTML.');
  }
  // Default subresources are limited to the chosen port, even on loopback.
  const permitted = origins || new Set([target.origin]);
  return {
    offline: false,
    url: target.href,
    allows(value) {
      const url = parseWebUrl(value);
      return !!url && permitted.has(url.origin);
    }
  };
}

module.exports = { launchChromium, sourcePolicy, socketAllowed, ToolInputError };
