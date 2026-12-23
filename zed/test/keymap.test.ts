import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("the Zed search snippet folds both sides of each example field", () => {
  const keymap = JSON.parse(readFileSync("keymap.json", "utf8"));
  const query = keymap.find((entry: any) => entry.bindings["ctrl-alt-cmd-7"]);
  assert.match(query.context, /BufferSearchBar && !in_replace > Editor/);
  const [action, { snippet }] = query.bindings["ctrl-alt-cmd-7"];
  assert.equal(action, "editor::InsertSnippet");
  // Unescape Zed snippet syntax to get the pattern sent to Find.
  const pattern = new RegExp(snippet.replace(/\\([\\}])/g, "$1"), "g");
  const html = readFileSync("example/product.html", "utf8");
  const matches = html.match(pattern);
  assert.equal(matches?.length, 6);
  const folded = html.replace(pattern, "…");
  assert.ok(folded.includes('"name": "…product-name…"'));
  assert.ok(folded.includes('"image": "…main-image…"'));
  assert.ok(folded.includes("<h1>…product-name…</h1>"));
  assert.ok(!folded.includes("&quot;"));
  assert.equal('{"type":"Product"}'.replace(pattern, "…"), '{"type":"Product"}');
});
