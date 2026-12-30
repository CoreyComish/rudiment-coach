/**
 * Writes the list of app files and a version made from their contents into sw.js.
 *   node scripts/build-sw.js           update sw.js
 *   node scripts/build-sw.js --check   fail if sw.js is out of date (used by CI)
 */

import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (file) => readFileSync(new URL(file, root));
const inDir = (dir, ext) =>
  readdirSync(new URL(dir, root))
    .filter((name) => name.endsWith(ext))
    .sort()
    .map((name) => dir + name);

const files = [
  "index.html",
  "manifest.webmanifest",
  "mic-worklet.js",
  "icon-192.png",
  "icon-512.png",
  "icon-maskable-512.png",
  ...inDir("css/", ".css"),
  ...inDir("fonts/", ".css"),
  ...inDir("fonts/", ".woff2"),
  ...inDir("js/", ".js"),
  ...inDir("vendor/", ".js"),
];

const GENERATED = /(\/\/ <generated>\n)[\s\S]*?(\/\/ <\/generated>)/;
const current = read("sw.js").toString();
const hash = createHash("sha256");
// The worker's own code counts too, but not the generated part.
hash.update(current.replace(GENERATED, ""));
for (const file of files) hash.update(file).update(read(file));

const list = files.map((file) => `  ${JSON.stringify(file)},\n`).join("");
const generated = `const VERSION = "${hash.digest("hex").slice(0, 12)}";\nconst FILES = [\n${list}];\n`;
const next = current.replace(GENERATED, `$1${generated}$2`);

if (process.argv.includes("--check")) {
  if (next !== current) {
    console.error("sw.js is out of date. Run `npm run sw` and commit the result.");
    process.exit(1);
  }
} else {
  writeFileSync(new URL("sw.js", root), next);
}
