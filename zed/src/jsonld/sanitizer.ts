import { createScanner, SyntaxKind } from "jsonc-parser";
import { findWebflowBindings, WebflowBindingMatch } from "../webflowBindings";
import { JsonLdRegion } from "./locator";

export interface SanitizedJsonLdRegion extends JsonLdRegion {
  sanitized: string;
  bindings: WebflowBindingMatch[];
}

export function sanitizeJsonLdRegion(region: JsonLdRegion): SanitizedJsonLdRegion {
  const bindings = findWebflowBindings(region.text);
  if (bindings.length === 0) {
    return { ...region, sanitized: region.text, bindings };
  }

  // Mask the inner JSON before scanning the surrounding JSONC. Slice by UTF-16
  // offset so both the parser and LSP retain their original positions.
  const parts: string[] = [];
  let cursor = 0;
  for (const { start, end } of bindings) {
    parts.push(region.text.slice(cursor, start), "_".repeat(end - start));
    cursor = end;
  }
  parts.push(region.text.slice(cursor));

  // A binding can be a whole value or one of several fields inside a URL.
  const scanner = createScanner(parts.join(""));
  bindings.forEach(({ start, end }, index) => {
    while (scanner.getPosition() <= start) {
      scanner.scan();
    }
    if (scanner.getToken() === SyntaxKind.Unknown) {
      parts[2 * index + 1] = `"${"_".repeat(end - start - 2)}"`;
    }
  });

  return {
    ...region,
    sanitized: parts.join(""),
    bindings: bindings.map((binding) => ({
      ...binding,
      start: binding.start + region.start,
      end: binding.end + region.start,
    })),
  };
}
