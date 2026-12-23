use std::{env, fs};
use zed_extension_api::{self as zed, settings::LspSettings, Result};

struct Webflow;

impl zed::Extension for Webflow {
    fn new() -> Self {
        Self
    }

    fn language_server_command(
        &mut self,
        _: &zed::LanguageServerId,
        _: &zed::Worktree,
    ) -> Result<zed::Command> {
        // Zed gives each extension a private working directory. Bundle the server
        // so opening a project never installs packages from the network.
        const SERVER: &[u8] = include_bytes!("../dist/server.cjs");
        let file = "webflow-server.cjs";
        if fs::read(file).as_deref().ok() != Some(SERVER) {
            fs::write(file, SERVER).map_err(|e| format!("Cannot unpack Webflow server: {e}"))?;
        }
        let path = env::current_dir().map_err(|e| e.to_string())?.join(file);
        Ok(zed::Command {
            command: zed::node_binary_path()?,
            args: vec![path.to_string_lossy().into_owned(), "--stdio".into()],
            env: vec![],
        })
    }

    fn language_server_initialization_options(
        &mut self,
        id: &zed::LanguageServerId,
        worktree: &zed::Worktree,
    ) -> Result<Option<zed::serde_json::Value>> {
        Ok(LspSettings::for_worktree(id.as_ref(), worktree)?.initialization_options)
    }
}

zed::register_extension!(Webflow);
