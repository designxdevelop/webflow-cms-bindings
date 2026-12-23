import * as assert from "assert";
import { describe, it } from "node:test";
import { parseJsonLdRegion } from "../src/jsonld/parser";
import { schemaData as data } from "../src/schema/data";
import {
  getCompletionsForKeyPosition,
  getRecommendedActionAtOffset,
} from "../src/schema/recommender";

describe("schema recommender", () => {
  it("suggests Product properties not already present", () => {
    const text = `{"@type":"Product",}`;
    const region = parseJsonLdRegion({ start: 0, end: text.length, text });
    const completions = getCompletionsForKeyPosition(region, text.indexOf("}"), data);
    const labels = completions.map((item) => item.propertyName);

    assert.ok(labels.includes("name"));
    assert.ok(labels.includes("image"));
    assert.ok(labels.includes("offers"));
  });

  it("only offers properties at key positions", () => {
    for (const source of [
      '{"@type": "Pro|duct"}',
      '{"@type": "Product", "sku": |}',
      '{"@type": "Product", "image": [|]}',
      '{"@type": "Product", /* | */}',
      '{"@type": "Product", // |\n}',
      '{"@type": "Product", "na|me {{wf {} }}": "example"}',
      '{"@type": "Product", "name" |: "example"}',
    ]) {
      const text = source.replace("|", "");
      const region = parseJsonLdRegion({ start: 0, end: text.length, text });
      assert.deepStrictEqual(getCompletionsForKeyPosition(region, source.indexOf("|"), data), [], source);
    }
  });

  it("replaces partial keys, handling paired quotes, existing values and following keys", () => {
    for (const source of [
      '{"@type":"Product", "|"}',
      '{"@type":"Product", "na|}',
      '{"@type":"Product", "name|"}',
      '{"@type":"Product", na|}',
      '{"@type":"Product", "na|m":"Chair"}',
      '{"@type":"Product", |"sku":"1"}',
      '{"@type":"Product", "na|","sku":"1"}',
    ]) {
      const text = source.replace("|", "");
      const start = 12;
      const region = parseJsonLdRegion({ start, end: start + text.length, text });
      const items = getCompletionsForKeyPosition(region, start + source.indexOf("|"), data);
      if (source.includes("sku")) assert.ok(!items.some((item) => item.propertyName === "sku"));
      const edit = items.find((item) => item.propertyName === "name");
      assert.ok(edit, source);
      const result = text.slice(0, edit.replaceStart - start)
        + edit.insertText.replace("${1}", "Chair")
        + text.slice(edit.replaceEnd - start);
      const parsed = JSON.parse(result);
      assert.strictEqual(parsed.name, "Chair");
      if (source.includes("sku")) assert.strictEqual(parsed.sku, "1");
    }
  });

  it("inserts into the correct nested object with its original indentation and line endings", () => {
    const text = '{\r\n\t"child": {\r\n\t\t"@type": "Product",\r\n\t\t"name": "🪑"\r\n\t}\r\n}';
    const start = 42;
    const region = parseJsonLdRegion({ start, end: start + text.length, text });
    const action = getRecommendedActionAtOffset(region, start + text.indexOf("Product"), data);
    assert.ok(action);
    const index = action.insertOffset - start;
    const updated = text.slice(0, index) + action.insertText + text.slice(index);
    assert.ok(updated.includes('"name": "🪑",\r\n\t\t"image": []'));
    const result = JSON.parse(updated);
    assert.deepStrictEqual(result.child.image, []);
    assert.strictEqual(result.child.name, "🪑");
    assert.strictEqual(result.image, undefined);
  });

  it("avoids quick fixes in structurally invalid documents", () => {
    const text = '{"@type":"Product"';
    const region = parseJsonLdRegion({ start: 0, end: text.length, text });
    assert.strictEqual(getRecommendedActionAtOffset(region, 1, data), undefined);
  });

  it("builds a recommended-field action for Product", () => {
    const text = `{"@type":"Product"}`;
    const region = parseJsonLdRegion({ start: 0, end: text.length, text });
    const action = getRecommendedActionAtOffset(region, text.indexOf("Product"), data);

    assert.ok(action);
    if (!action) {
      return;
    }
    assert.strictEqual(action.typeName, "Product");
    assert.ok(action.missing.includes("name"));
    assert.ok(action.missing.includes("image"));
    assert.ok(action.missing.includes("offers"));
    assert.ok(action.insertText.includes(`"name"`));
  });
});
