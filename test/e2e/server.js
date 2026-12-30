/**
 * Static server for local use and the browser tests.
 *   node test/e2e/server.js   serves the app at http://localhost:4173
 */

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";

const root = new URL("../../", import.meta.url);
const TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};

/**
 * `settings` can be changed while it runs: `release` makes sw.js look like another version of
 * the app, and `down` drops every connection, as if the phone were offline.
 */
export function appServer(settings = {}) {
  return createServer(async (req, res) => {
    if (settings.down) return req.socket.destroy();
    const url = new URL(req.url, "http://localhost");
    const path = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
    try {
      let body = await readFile(new URL(path, root));
      if (path === "sw.js" && settings.release)
        body = body.toString().replace(/VERSION = "/, `VERSION = "${settings.release}`);
      res.writeHead(200, { "content-type": TYPES[extname(path)] || "text/plain" });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  appServer().listen(Number(process.env.PORT || 4173));
