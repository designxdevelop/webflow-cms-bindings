import {
  CodeActionKind, CompletionItemKind, createConnection, DiagnosticSeverity,
  InsertTextFormat, MarkupKind, ProposedFeatures, Range, SemanticTokensBuilder,
  TextDocuments, TextDocumentSyncKind, TextEdit,
} from "vscode-languageserver/node";
import { TextDocument } from "vscode-languageserver-textdocument";
import { findJsonLdRegions } from "./jsonld/locator";
import { parseJsonLdRegions } from "./jsonld/parser";
import { schemaData } from "./schema/data";
import { getCompletionsForKeyPosition, getRecommendedActionAtOffset } from "./schema/recommender";
import { validateParsedRegion } from "./schema/validator";
import { findWebflowBindings, getBindingDisplayName, WebflowBindingMatch } from "./webflowBindings";

const connection = createConnection(ProposedFeatures.all);
const documents = new TextDocuments(TextDocument);
interface Options {
  hints?: boolean;
  highlights?: boolean;
  validate?: boolean;
  severity?: "error" | "warning" | "information";
  recommend?: boolean;
  includeGoogleRequired?: boolean;
}
let options: Options = {};

connection.onInitialize(({ initializationOptions }) => {
  options = initializationOptions ?? {};
  return {
    capabilities: {
      textDocumentSync: TextDocumentSyncKind.Incremental,
      hoverProvider: true,
      inlayHintProvider: options.hints !== false,
      semanticTokensProvider: options.highlights === false ? undefined : {
        legend: { tokenTypes: ["macro"], tokenModifiers: ["webflow"] },
        full: true,
      },
      completionProvider: options.recommend === false ? undefined : { triggerCharacters: ['"'] },
      codeActionProvider: options.recommend !== false && options.includeGoogleRequired !== false,
    },
  };
});

function analyze(document: TextDocument) {
  const text = document.getText();
  const language = document.languageId.toLowerCase();
  const bindings = findWebflowBindings(text);
  // Leave ordinary config files to the user's JSON language server.
  const relevant = language === "html" || /\.(jsonld|schema\.json)$/i.test(document.uri)
    || /"@(?:context|type|graph)"\s*:/.test(text) || bindings.length > 0;
  const regions = relevant && (options.validate !== false || options.recommend !== false)
    ? parseJsonLdRegions(findJsonLdRegions(text, language, document.uri)) : [];
  return { bindings, regions };
}

const cache = new Map<string, ReturnType<typeof analyze>>();
function analysis(document: TextDocument) {
  let value = cache.get(document.uri);
  if (!value) {
    value = analyze(document);
    cache.set(document.uri, value);
  }
  return value;
}

function range(document: TextDocument, start: number, end: number) {
  return Range.create(document.positionAt(start), document.positionAt(end));
}

const timers = new Map<string, NodeJS.Timeout>();
documents.onDidChangeContent(({ document }) => {
  const { uri } = document;
  cache.delete(uri);
  if (options.validate === false) return;
  clearTimeout(timers.get(uri));
  timers.set(uri, setTimeout(() => {
    timers.delete(uri);
    const severity = options.severity === "error" ? DiagnosticSeverity.Error
      : options.severity === "information" ? DiagnosticSeverity.Information : DiagnosticSeverity.Warning;
    const diagnostics = analysis(document).regions.flatMap(region =>
      validateParsedRegion(region, schemaData, options.includeGoogleRequired).map(issue => ({
        source: "Webflow Schema",
        code: issue.kind,
        message: issue.message,
        severity: issue.kind === "syntax" ? DiagnosticSeverity.Error
          : issue.kind === "missingRecommended" ? DiagnosticSeverity.Information : severity,
        range: range(document, issue.offset, issue.offset + issue.length),
      })),
    );
    void connection.sendDiagnostics({ uri, version: document.version, diagnostics });
  }, 100));
});

documents.onDidClose(({ document: { uri } }) => {
  clearTimeout(timers.get(uri));
  timers.delete(uri);
  cache.delete(uri);
  void connection.sendDiagnostics({ uri, diagnostics: [] });
});

function describeBinding(binding: WebflowBindingMatch) {
  return ["Webflow CMS binding", binding.path && "Field: " + binding.path,
    binding.fieldType && "Type: " + binding.fieldType].filter(Boolean).join("\n");
}

connection.onHover(({ textDocument, position }) => {
  const doc = documents.get(textDocument.uri);
  if (!doc) return null;
  const offset = doc.offsetAt(position);
  const binding = analysis(doc).bindings.find(b => b.start <= offset && offset < b.end);
  return binding ? {
    contents: { kind: MarkupKind.PlainText, value: describeBinding(binding) },
    range: range(doc, binding.start, binding.end),
  } : null;
});

connection.languages.inlayHint.on(({ textDocument, range }) => {
  const doc = documents.get(textDocument.uri);
  if (!doc || options.hints === false) return [];
  const start = doc.offsetAt(range.start);
  const end = doc.offsetAt(range.end);
  // Put the hint inside the prefix fold, so the visible path won't be repeated.
  const prefixLength = "{{wf".length;
  return analysis(doc).bindings.flatMap(binding => {
    const offset = binding.start + prefixLength;
    if (offset < start || offset >= end) return [];
    return [{
      position: doc.positionAt(offset),
      label: getBindingDisplayName(binding).replace(/\s+/g, " ") || "Webflow field",
      tooltip: describeBinding(binding),
      paddingLeft: true,
    }];
  });
});

connection.languages.semanticTokens.on(({ textDocument }) => {
  const doc = documents.get(textDocument.uri);
  const tokens = new SemanticTokensBuilder();
  if (doc && options.highlights !== false) {
    const text = doc.getText();
    for (const { start, end } of analysis(doc).bindings) {
      // LSP lengths are UTF-16 units and tokens must not include line endings.
      for (const part of text.slice(start, end).matchAll(/[^\r\n]+/g)) {
        const pos = doc.positionAt(start + part.index);
        tokens.push(pos.line, pos.character, part[0].length, 0, 1);
      }
    }
  }
  return tokens.build();
});

function regionAt(doc: TextDocument, offset: number) {
  return analysis(doc).regions.find(r => r.start <= offset && offset <= r.end);
}

connection.onCompletion(({ textDocument, position }) => {
  const doc = documents.get(textDocument.uri);
  if (!doc || options.recommend === false) return [];
  const offset = doc.offsetAt(position);
  const region = regionAt(doc, offset);
  if (!region) return [];
  return getCompletionsForKeyPosition(region, offset, schemaData).map(item => ({
    label: item.propertyName,
    kind: CompletionItemKind.Property,
    detail: "Schema.org · " + (item.expectedTypes.join(" | ") || "property"),
    documentation: item.comment,
    insertTextFormat: InsertTextFormat.Snippet,
    textEdit: TextEdit.replace(range(doc, item.replaceStart, item.replaceEnd), item.insertText),
  }));
});

connection.onCodeAction(({ textDocument, range, context }) => {
  const doc = documents.get(textDocument.uri);
  if (!doc || options.recommend === false || options.includeGoogleRequired === false
    || (context.only && !context.only.includes(CodeActionKind.QuickFix))) return [];
  const offset = doc.offsetAt(range.start);
  const region = regionAt(doc, offset);
  if (!region || region.syntaxIssues.length) return [];
  const action = getRecommendedActionAtOffset(region, offset, schemaData);
  if (!action) return [];
  return [{
    title: "Insert recommended properties for " + action.typeName,
    kind: CodeActionKind.QuickFix,
    edit: { changes: {
      [doc.uri]: [TextEdit.insert(doc.positionAt(action.insertOffset), action.insertText)],
    } },
  }];
});

documents.listen(connection);
connection.listen();
