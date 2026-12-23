import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { test } from "node:test";
import { createMessageConnection, StreamMessageReader, StreamMessageWriter } from "vscode-jsonrpc/node";
import {
  CodeAction, CompletionItem, Diagnostic, Hover, InlayHint, PublishDiagnosticsParams,
  Range, SemanticTokens, TextEdit,
} from "vscode-languageserver/node";
import { TextDocument } from "vscode-languageserver-textdocument";

test("bundled server handles live HTML edits over stdio", { timeout: 5000 }, async t => {
  const server = spawn(process.execPath, ["dist/server.cjs", "--stdio"], { stdio: ["pipe", "pipe", "inherit"] });
  const client = createMessageConnection(new StreamMessageReader(server.stdout), new StreamMessageWriter(server.stdin));
  t.after(() => {
    client.dispose();
    server.kill();
  });
  client.listen();
  await client.sendRequest("initialize", { processId: process.pid, rootUri: null, capabilities: {} });
  await client.sendNotification("initialized", {});
  const uri = "file:///product.html";
  const textDocument = { uri };
  const binding = "{{wf {&quot;path&quot;:&quot;hero&quot;,&quot;type&quot;:&quot;ImageRef&quot;\\} }}";
  const text = '<script type="application/ld+json">\r\n{"@type":"Product","name":"🪑","image":"' + binding + '"}\r\n</script>';
  const doc = TextDocument.create(uri, "html", 1, text);
  const start = text.indexOf(binding);
  const position = doc.positionAt(start);
  const range = Range.create(doc.positionAt(0), doc.positionAt(text.length));
  const diagnostics = new Promise<Diagnostic[]>(resolve =>
    client.onNotification("textDocument/publishDiagnostics", (event: PublishDiagnosticsParams) => {
      if (event.uri === uri) resolve(event.diagnostics);
    }));
  await client.sendNotification("textDocument/didOpen", { textDocument: { uri, languageId: "html", version: 1, text } });
  const hover = await client.sendRequest<Hover>("textDocument/hover", { textDocument, position });
  assert.match(JSON.stringify(hover.contents), /ImageRef/);
  assert.equal(doc.getText(hover.range), binding);
  const hints = await client.sendRequest<InlayHint[]>("textDocument/inlayHint", { textDocument, range });
  assert.equal(hints[0].label, "hero");
  assert.deepEqual(hints[0].position, doc.positionAt(start + "{{wf".length));
  const tokens = await client.sendRequest<SemanticTokens>("textDocument/semanticTokens/full", { textDocument });
  assert.deepEqual(tokens.data, [1, position.character, binding.length, 0, 1]);
  const issues = await diagnostics;
  assert.deepEqual(issues.filter(d => d.severity !== 3).map(d => d.code), ["missingRequired"]);
  const actions = await client.sendRequest<CodeAction[]>("textDocument/codeAction", {
    textDocument, range: issues[0].range, context: { diagnostics: issues },
  });
  const edited = TextDocument.applyEdits(doc, actions[0].edit!.changes![uri]);
  assert.ok(edited.includes(binding));
  assert.ok(edited.includes('"offers":'));
  const end = doc.positionAt(text.indexOf('}\r\n</script>'));
  await client.sendNotification("textDocument/didChange", {
    textDocument: { uri, version: 2 },
    contentChanges: [{ range: Range.create(end, end), text: ',"sk"' }],
  });
  const items = await client.sendRequest<CompletionItem[]>("textDocument/completion", {
    textDocument, position: { line: end.line, character: end.character + 4 },
  });
  assert.match(items.find(item => item.label === "sku")!.textEdit!.newText, /^"sku":/);
  assert.ok(!items.some(item => item.label === "name"));
  await client.sendNotification("textDocument/didClose", { textDocument });
  assert.equal(await client.sendRequest("textDocument/hover", { textDocument, position }), null);
  await client.sendRequest("shutdown");
  await client.sendNotification("exit");
});
