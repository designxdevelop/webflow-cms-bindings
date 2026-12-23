import { createScanner, findNodeAtOffset, getLocation, Node as JsonNode, SyntaxKind } from "jsonc-parser";
import { ParsedJsonLdRegion } from "../jsonld/parser";
import {
  getAllPropertiesForType,
  getGoogleRequirementsForType,
  SchemaData,
} from "./data";
import { getObjectKeys, getPropertyValueNode, getStringValues } from "./validator";

export interface RecommendedAction {
  typeName: string;
  missing: string[];
  insertOffset: number;
  insertText: string;
}

export interface PropertyRecommendation {
  propertyName: string;
  expectedTypes: string[];
  comment: string;
  replaceStart: number;
  replaceEnd: number;
  insertText: string;
}

export function getCompletionsForKeyPosition(
  region: ParsedJsonLdRegion,
  absoluteOffset: number,
  data: SchemaData,
): PropertyRecommendation[] {
  if (!region.root) {
    return [];
  }
  const relativeOffset = absoluteOffset - region.start;
  if (relativeOffset < 0 || relativeOffset > region.text.length) {
    return [];
  }

  const location = getLocation(region.sanitized, relativeOffset);
  if (!location.isAtPropertyKey || typeof location.path.at(-1) !== "string") {
    return [];
  }

  const objectNode = findEnclosingObject(region.root, relativeOffset);
  if (!objectNode) {
    return [];
  }

  const typeNames = getStringValues(getPropertyValueNode(objectNode, "@type"), region).filter(
    (typeName) => data.schema.types[typeName],
  );
  if (typeNames.length === 0) {
    return [];
  }

  const edit = getKeyEdit(region.sanitized, objectNode.offset, relativeOffset);
  if (!edit || region.text.slice(edit.start, edit.end) !== region.sanitized.slice(edit.start, edit.end)) {
    return [];
  }

  const comma = edit.next === SyntaxKind.StringLiteral ? "," : "";
  const present = getObjectKeys(objectNode);
  // The parser also emits a property for an unfinished key without a value.
  if (edit.end > edit.start && edit.next !== SyntaxKind.ColonToken && location.previousNode?.offset === edit.start) {
    present.delete(location.previousNode.value);
  }
  const properties = new Set<string>();
  for (const typeName of typeNames) {
    for (const prop of getAllPropertiesForType(data, typeName)) {
      properties.add(prop);
    }
  }

  return [...properties]
    .filter((prop) => !present.has(prop))
    .sort()
    .map((prop) => {
      const info = data.schema.properties[prop];
      return {
        propertyName: prop,
        expectedTypes: info?.expectedTypes ?? [],
        comment: info?.comment ?? "",
        replaceStart: region.start + edit.start,
        replaceEnd: region.start + edit.end,
        insertText: edit.next === SyntaxKind.ColonToken
          ? `"${prop}"`
          : `"${prop}": ${snippetValueForProperty(prop, info?.expectedTypes ?? [])}${comma}`,
      };
    });
}

export function getRecommendedActionAtOffset(
  region: ParsedJsonLdRegion,
  absoluteOffset: number,
  data: SchemaData,
): RecommendedAction | undefined {
  if (!region.root || region.syntaxIssues.length > 0) {
    return undefined;
  }

  const relativeOffset = absoluteOffset - region.start;
  const objectNode = findEnclosingObject(region.root, relativeOffset);
  if (!objectNode) {
    return undefined;
  }

  const typeNames = getStringValues(getPropertyValueNode(objectNode, "@type"), region).filter(
    (typeName) => data.schema.types[typeName],
  );
  if (typeNames.length === 0) {
    return undefined;
  }

  const present = getObjectKeys(objectNode);
  const missing = new Set<string>();
  for (const typeName of typeNames) {
    const requirements = getGoogleRequirementsForType(data, typeName);
    if (!requirements) {
      continue;
    }
    for (const prop of [...requirements.required, ...requirements.recommended]) {
      if (!present.has(prop)) {
        missing.add(prop);
      }
    }
  }

  if (missing.size === 0) {
    return undefined;
  }

  const last = objectNode.children?.at(-1);
  if (!last) {
    return undefined;
  }
  const missingList = [...missing];
  const insertAt = last.offset + last.length;
  const text = region.text;
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  const lineStart = text.lastIndexOf("\n", last.offset) + 1;
  const indent = text.slice(lineStart, last.offset);
  const separator = lineStart > objectNode.offset && /^[ \t]*$/.test(indent)
    ? `,${newline}${indent}`
    : ", ";
  const fields = missingList.map((prop) => {
    const types = data.schema.properties[prop]?.expectedTypes ?? [];
    return `"${prop}": ${defaultValueForProperty(prop, types)}`;
  });
  return {
    typeName: typeNames[0],
    missing: missingList,
    insertOffset: region.start + insertAt,
    insertText: separator + fields.join(separator),
  };
}

export function findEnclosingObject(root: JsonNode, relativeOffset: number): JsonNode | undefined {
  const node = findNodeAtOffset(root, relativeOffset, true);
  let current: JsonNode | undefined = node;
  while (current) {
    if (current.type === "object") {
      return current;
    }
    current = current.parent;
  }
  return undefined;
}

function getKeyEdit(text: string, objectStart: number, offset: number) {
  const scanner = createScanner(text);
  scanner.setPosition(objectStart);
  let previous: SyntaxKind | undefined;
  while (scanner.getPosition() < offset) {
    const token = scanner.scan();
    if (scanner.getPosition() < offset && token !== SyntaxKind.Trivia &&
        token !== SyntaxKind.LineBreakTrivia && token !== SyntaxKind.LineCommentTrivia &&
        token !== SyntaxKind.BlockCommentTrivia) {
      previous = token;
    }
  }
  const token = scanner.getToken();
  if (token === SyntaxKind.LineCommentTrivia ||
      (token === SyntaxKind.BlockCommentTrivia && scanner.getPosition() > offset)) {
    return undefined;
  }

  let start = offset;
  let end = offset;
  if (token === SyntaxKind.StringLiteral || token === SyntaxKind.Unknown) {
    start = scanner.getTokenOffset();
    // An unmatched quote can swallow the remainder of the line, including
    // the closing brace. Only replace a property name and its own quotes.
    const key = /^"?[\w@-]*"?/.exec(text.slice(start, scanner.getPosition()))![0];
    end = start + key.length;
    if (end < offset || (end !== scanner.getPosition() && !scanner.getTokenError())) {
      return undefined;
    }
  } else if (token === SyntaxKind.OpenBraceToken || token === SyntaxKind.CommaToken) {
    previous = token;
  }
  if (previous !== SyntaxKind.OpenBraceToken && previous !== SyntaxKind.CommaToken) {
    return undefined;
  }

  const lookahead = createScanner(text, true);
  lookahead.setPosition(end);
  return { start, end, next: lookahead.scan() };
}

function snippetValueForProperty(prop: string, expectedTypes: string[]): string {
  if (expectedTypes.some((type) => type === "URL")) {
    return '"${1:https://example.com}"';
  }
  if (expectedTypes.some((type) => type === "Number" || type === "Integer")) {
    return "${1:0}";
  }
  if (isLikelyObject(prop, expectedTypes)) {
    return "{\n  \"@type\": \"${1:Thing}\"\n}";
  }
  if (isLikelyArray(prop)) {
    return "[\n  ${1}\n]";
  }
  return '"${1}"';
}

function defaultValueForProperty(prop: string, expectedTypes: string[]): string {
  if (isLikelyArray(prop)) {
    return "[]";
  }
  if (isLikelyObject(prop, expectedTypes)) {
    return "{ \"@type\": \"Thing\" }";
  }
  if (expectedTypes.some((type) => type === "Number" || type === "Integer")) {
    return "0";
  }
  return "\"\"";
}

function isLikelyArray(prop: string): boolean {
  return [
    "image",
    "sameAs",
    "recipeIngredient",
    "recipeInstructions",
    "itemListElement",
    "mainEntity",
    "contactPoint",
  ].includes(prop);
}

function isLikelyObject(prop: string, expectedTypes: string[]): boolean {
  if (["offers", "aggregateRating", "brand", "author", "publisher", "address", "location"].includes(prop)) {
    return true;
  }
  return expectedTypes.some((type) => /^[A-Z]/.test(type) && !["Text", "URL", "Date", "DateTime"].includes(type));
}
