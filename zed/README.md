# Webflow CMS Bindings for Zed

Hover a `{{wf ...}}` binding for its decoded field path and type. Enable Zed's inlay hints for a label beside the binding and semantic tokens for theme-based highlighting. Copying and saving preserve the encoded text. Zed's [extension API](https://docs.rs/zed_extension_api/latest/zed_extension_api/trait.Extension.html) doesn't offer VS Code's inline text replacement, so the original binding stays visible.

## Try it

1. With the extension installed, run `zed -n example example/product.html` from this folder. The example folder includes [project settings](example/.zed/settings.json) for labels and highlighting. Use the HTML extension for HTML support.
2. Hover the encoded image on line 10 to see `main-image` and `ImageRef`.
3. Put the cursor inside the Product object and invoke **editor: toggle code actions**. Choose **Insert recommended properties for Product** to add the missing fields, including `offers`. Replace the placeholders with real values.
4. For property suggestions, add a comma after a value and begin a new quoted key.

For another project, merge the following into its `.zed/settings.json`. These are [Zed display settings](https://zed.dev/docs/configuring-languages) and may also show hints and highlights from other language servers.

```json
{
  "inlay_hints": { "enabled": true, "show_other_hints": true },
  "semantic_tokens": "combined",
  "file_types": { "JSON": ["*.jsonld"] }
}
```

## Fold bindings in Zed on macOS

The optional [keymap](keymap.json) works with Zed 1.33 and the default macOS shortcuts. To install it, merge its entries into the array in **zed: open keymap file**. The keymap is separate from the extension.

1. Focus the file editor with Find closed, regular expression search off and whole-word search off.
2. Press **⌘⌥⇧B**. Wait for Find to highlight the encoded pieces. The example has six matches for three bindings.
3. Press **⌘⌥⇧B** again while Find has focus. Zed folds the matches, closes Find and leaves each path visible, like `…main-image…`.
4. Press **⌘K** then **⌘J** to unfold everything in the current editor, including unrelated folds.

The shortcut targets Webflow’s entity-encoded `path` then `type` format. Each side matches independently. Check the highlights before folding unusual bindings. The visible path is still editable source. Select the entire folded binding to copy its original markup.

The first press toggles regex search and replaces the current Find query. If regex was already on, press **⌥⌘X** to enable it again before folding. The second press operates on the current Find results and toggles regex back off. Pressing it in an unrelated Find session can fold those results too. The keymap uses **⌃⌥⌘6** through **⌃⌥⌘0** internally while Find is open.

## Scope

- Bindings work in HTML, JSON, JSONC, JavaScript, TypeScript and TSX.
- Schema checks apply to HTML scripts with type `application/ld+json`, JSON and JSONC containing bindings or JSON-LD markers, and files recognized as JSON with the suffix `.jsonld` or `.schema.json`. The server masks bindings in memory and preserves UTF-16 offsets. Other JSON language servers may still report invalid Webflow syntax.
- The bundled Schema.org subset and rich-result rules come from [the VS Code extension](../vscode/data/) under the included MIT license. They are offline suggestions with limited coverage. Validation never applies edits automatically.

Optional defaults in Zed settings, under `lsp`. Restart the language server after changing initialization options. Severity accepts `error`, `warning` or `information`.

```json
{
  "lsp": {
    "webflow-cms-bindings": {
      "initialization_options": {
        "hints": true,
        "highlights": true,
        "validate": true,
        "severity": "warning",
        "recommend": true,
        "includeGoogleRequired": true
      }
    }
  }
}
```

## Build and install

Use Node 22+ and stable Rust via rustup. Run these commands in the `zed/` directory.

```sh
rustup target add wasm32-wasip2
npm ci
npm test
npm run build
```

The build bundles the Node language server and schema data into `extension.wasm`. At runtime the extension unpacks the server in Zed's extension work directory and runs it with Zed's Node binary. No project dependencies or Webflow credentials are needed.

For a local macOS installation, copy `extension.toml` and `extension.wasm` into `~/Library/Application Support/Zed/extensions/installed/webflow-cms-bindings/` and restart Zed. To remove that local installation, quit Zed and move just that directory out of `installed`.

For development, run `npm run bundle` before using [zed: install dev extension](https://zed.dev/docs/extensions/developing-extensions) on this folder. Rebundle after changing TypeScript or schema data, then rebuild the dev extension.
