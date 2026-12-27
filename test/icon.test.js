import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url));

test("the inlined Home Screen icon matches apple-touch-icon.png", () => {
  const html = read("index.html").toString();
  const links = [
    ...html.matchAll(/<link\s+rel="apple-touch-icon"[^>]*href="data:image\/png;base64,([^"]+)"/g),
  ];
  assert.equal(links.length, 1);
  assert.ok(Buffer.from(links[0][1], "base64").equals(read("apple-touch-icon.png")));
});
