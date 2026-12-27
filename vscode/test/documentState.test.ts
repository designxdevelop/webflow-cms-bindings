import * as assert from "assert";
import { DocumentStateManager, VersionedDocumentLike } from "../src/documentState";
import { findJsonLdRegions } from "../src/jsonld/locator";
import { parseJsonLdRegions } from "../src/jsonld/parser";

function makeDoc(uri: string, version: number, text: string, isClosed = false) {
  return {
    uri: { toString: () => uri },
    version,
    isClosed,
    text,
  };
}

describe("DocumentStateManager", () => {
  it("reuses parsed regions for matching document version and reparses immediately after edits", () => {
    const state = new DocumentStateManager();
    let parseCount = 0;

    const parse = (doc: ReturnType<typeof makeDoc>) => {
      parseCount += 1;
      return parseJsonLdRegions(findJsonLdRegions(doc.text, "json", "schema.json"));
    };

    const v1 = makeDoc("file:///page.json", 1, '{"@context":"https://schema.org","@type":"Article"}');
    const first = state.getParsedRegions(v1, () => parse(v1));
    const cached = state.getParsedRegions(v1, () => parse(v1));

    assert.strictEqual(parseCount, 1);
    assert.strictEqual(cached, first);
    assert.strictEqual(state.cacheSize, 1);

    // Immediate edit before any debounce runs must invalidate stale cached regions.
    const v2 = makeDoc(
      "file:///page.json",
      2,
      '{"@context":"https://schema.org","@type":"Product","name":"Chair"}',
    );
    const updated = state.getParsedRegions(v2, () => parse(v2));
    assert.strictEqual(parseCount, 2);
    assert.notStrictEqual(updated, first);
    assert.strictEqual(updated.length, 1);
    assert.ok(updated[0].sanitized.includes('"Product"'));

    // Subsequent reads at v2 reuse the v2 entry.
    const cachedV2 = state.getParsedRegions(v2, () => parse(v2));
    assert.strictEqual(parseCount, 2);
    assert.strictEqual(cachedV2, updated);
  });

  it("clears cache, diagnostics and pending debounce timers on document close with zero retained entries", async () => {
    const state = new DocumentStateManager();
    const clearedDiagnostics: string[] = [];
    const firedCallbacks: string[] = [];

    for (let i = 0; i < 50; i += 1) {
      const uri = `file:///doc-${i}.json`;
      const doc: VersionedDocumentLike = makeDoc(uri, 1, '{"@type":"Thing"}');
      state.setParsedRegions(doc, []);
      state.schedule(uri, 25, () => {
        firedCallbacks.push(uri);
      });
    }

    assert.strictEqual(state.cacheSize, 50);
    assert.strictEqual(state.pendingTimerCount, 50);

    for (let i = 0; i < 50; i += 1) {
      const uri = `file:///doc-${i}.json`;
      state.closeDocument(uri, () => {
        clearedDiagnostics.push(uri);
      });
    }

    assert.strictEqual(state.cacheSize, 0);
    assert.strictEqual(state.pendingTimerCount, 0);
    assert.strictEqual(clearedDiagnostics.length, 50);

    // Wait past debounce interval to prove cancelled timers never run or repopulate state.
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.deepStrictEqual(firedCallbacks, []);
    assert.strictEqual(state.cacheSize, 0);
  });

  it("never caches regions for already-closed documents and clears everything on clearAll", () => {
    const state = new DocumentStateManager();
    const closed = makeDoc("file:///closed.json", 1, '{"@type":"Thing"}', true);
    state.getParsedRegions(closed, () => []);
    state.setParsedRegions(closed, []);
    assert.strictEqual(state.cacheSize, 0);

    const open = makeDoc("file:///open.json", 1, '{"@type":"Thing"}');
    state.setParsedRegions(open, []);
    state.schedule("file:///open.json", 1000, () => {});
    assert.strictEqual(state.cacheSize, 1);
    assert.strictEqual(state.pendingTimerCount, 1);

    state.clearAll();
    assert.strictEqual(state.cacheSize, 0);
    assert.strictEqual(state.pendingTimerCount, 0);
  });
});
