// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
/**
 * Byte-pinned CDN fixture for the simulation harness (measurement only).
 *
 * The sandboxed Chromium used by the sim cannot fetch the page's CDN scripts reliably, which
 * makes a run fail at boot and still look "deterministic" (two boot failures are identical).
 * When SIM_CDN_FIXTURE_DIR is set, the four runtime assets are served from local files whose
 * SHA-256 values are recorded in diagnostics/tracking/cdn/CDN_SHA256SUMS.txt.
 *
 * Nothing here changes the game: it changes which bytes the browser receives for a URL.
 */
const fs = require("node:fs");
const path = require("node:path");

const CDN_MAP = new Map([
  ["https://unpkg.com/react@18/umd/react.development.js", "react.js"],
  ["https://unpkg.com/react-dom@18/umd/react-dom.development.js", "react-dom.js"],
  ["https://unpkg.com/@babel/standalone/babel.min.js", "babel.js"],
  ["https://cdn.tailwindcss.com", "tailwind.js"],
  ["https://cdn.tailwindcss.com/", "tailwind.js"],
]);

function installCdnFixture(chromium) {
  const dir = process.env.SIM_CDN_FIXTURE_DIR;
  if (!dir) return false;
  if (chromium.__gbCdnFixtured) return true;
  const missing = ["react.js", "react-dom.js", "babel.js", "tailwind.js"]
    .filter((f) => !fs.existsSync(path.join(dir, f)));
  if (missing.length) {
    throw new Error(`SIM_CDN_FIXTURE_DIR is missing ${missing.join(", ")}`);
  }
  const launch = chromium.launch.bind(chromium);
  chromium.launch = async (...opts) => {
    const browser = await launch(...opts);
    const createContext = browser.newContext.bind(browser);
    browser.newContext = async (...ctxOpts) => {
      const context = await createContext(...ctxOpts);
      await context.route("**/*", async (route) => {
        const url = new URL(route.request().url());
        const local = CDN_MAP.get(url.href);
        if (local) {
          return route.fulfill({
            path: path.join(dir, local),
            contentType: "text/javascript",
            headers: { "access-control-allow-origin": "*" },
          });
        }
        if (url.hostname === "127.0.0.1" || url.hostname === "localhost") return route.continue();
        return route.abort();
      });
      return context;
    };
    return browser;
  };
  chromium.__gbCdnFixtured = true;
  return true;
}

module.exports = { installCdnFixture, CDN_MAP };
