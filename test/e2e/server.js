/**
 * Static server for the browser tests. A "release" cookie makes sw.js look like another
 * version of the app, to test updates.
 */

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";

const root = new URL("../../", import.meta.url);
const TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};

createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const release = /release=(\w+)/.exec(req.headers.cookie || "");
  const path = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
  try {
    let body = await readFile(new URL(path, root));
    if (path === "sw.js" && release)
      body = body.toString().replace(/VERSION = "/, `VERSION = "${release[1]}`);
    res.writeHead(200, { "content-type": TYPES[extname(path)] || "text/plain" });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(Number(process.env.PORT || 4173));
