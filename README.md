# Webflow CMS Bindings

Read Webflow CMS field names in your editor without changing the encoded `{{wf ...}}` text you copy back into Webflow.

| Editor | How fields appear | Setup |
| --- | --- | --- |
| VS Code and Cursor | Compact field-name pills by default, with optional highlighting | [Build and install the VSIX](vscode/README.md#installation) |
| Zed | Inline field names and highlighting, with optional folding on macOS | [Build and install the extension](zed/README.md#build-and-install) · [Set up folding](zed/README.md#fold-bindings-in-zed-on-macos) |

Both extensions show the field path and type on hover. They also check JSON-LD syntax, suggest Schema.org properties and offer quick fixes for missing rich-result fields. The bundled rules cover a subset of Schema.org.

## Try an example

Open [product.html](zed/example/product.html) in either editor. Hover the image binding to see the field `main-image` and its Webflow type `ImageRef`. The example intentionally omits `offers` so you can try the Product quick fix.

## Development

Clone the repository and run commands inside the editor folder you want to work on. Each extension has its own dependencies and lockfile.

```sh
git clone https://github.com/designxdevelop/webflow-cms-bindings.git
cd webflow-cms-bindings
```

- [VS Code and Cursor](vscode/) — run `npm ci`, `npm test` and `npm run test:artifact` in `vscode/`.
- [Zed](zed/) — run `npm ci` and `npm test` in `zed/`. Building the extension also requires Rust and the `wasm32-wasip2` target.

## License

[MIT](LICENSE)
