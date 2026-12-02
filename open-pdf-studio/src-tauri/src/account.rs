//! Sign in with the OpenAEC account, the standard of every OpenAEC tool: the
//! commands around the crate `openaec-account`, which signs in through the
//! system browser at the OpenAEC cloud and keeps the tokens in the credential
//! store of the operating system. Every OpenAEC tool uses the same entry, so
//! signing in once signs in every tool on this computer.
//!
//! Tokens never go to the webview: the frontend gets the name, the e-mail
//! address and the environments (js/account/).
//!
//! Where the credential store does not keep an entry (a Linux system without
//! a secret service, a container), signing in must still work: the tokens are
//! then kept in the memory of this process, for this session only.

use openaec_account::{access_token, account_of, sign_in, sign_out, Account, Config, KeyringStore, MemoryStore, Store, Tokens};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};

#[derive(Default)]
pub struct AccountState {
    cancel: Arc<AtomicBool>,
}

/// The tokens of this session, next to the credential store.
fn geheugen() -> &'static MemoryStore {
    static GEHEUGEN: OnceLock<MemoryStore> = OnceLock::new();
    GEHEUGEN.get_or_init(MemoryStore::default)
}

/// The credential store of the operating system, with this process as a
/// fallback. The credential store goes first when it has an entry: another
/// OpenAEC tool may have signed in, refreshed or signed out in the meantime.
struct Opslag {
    sleutelbos: KeyringStore,
}

impl Store for Opslag {
    fn load(&self) -> Option<Tokens> {
        self.sleutelbos.load().or_else(|| geheugen().load())
    }

    fn save(&self, tokens: &Tokens) -> Result<(), String> {
        geheugen().save(tokens)?;
        // Not kept by the operating system: signed in for this session.
        if let Err(e) = self.sleutelbos.save(tokens) {
            log::warn!("[account] {e}; signed in for this session only");
        }
        Ok(())
    }

    fn clear(&self) -> Result<(), String> {
        geheugen().clear()?;
        self.sleutelbos.clear()
    }
}

fn opslag() -> (Config, Opslag) {
    let config = Config::from_env();
    let sleutelbos = KeyringStore::new(&config);
    (config, Opslag { sleutelbos })
}

#[tauri::command]
pub fn account_status() -> Account {
    let (config, store) = opslag();
    account_of(&config, store.load().as_ref())
}

#[tauri::command]
pub async fn account_sign_in(
    app: tauri::AppHandle,
    state: tauri::State<'_, AccountState>,
    language: Option<String>,
) -> Result<Account, String> {
    use tauri_plugin_shell::ShellExt;

    // Signing in opens the browser of the user; not from a headless test instance.
    crate::headless::weiger("account_sign_in (browser)")?;

    let cancel = state.cancel.clone();
    cancel.store(false, Ordering::SeqCst);
    let dutch = language.as_deref().is_some_and(|l| l.starts_with("nl"));
    tauri::async_runtime::spawn_blocking(move || {
        let (config, store) = opslag();
        #[allow(deprecated)]
        let open = |url: &str| app.shell().open(url, None).map_err(|e| format!("browser: {e}"));
        sign_in(&config, &store, &open, &cancel, dutch)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn account_cancel(state: tauri::State<'_, AccountState>) {
    state.cancel.store(true, Ordering::SeqCst);
}

#[tauri::command]
pub async fn account_sign_out() -> Result<Account, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let (config, store) = opslag();
        sign_out(&config, &store)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// For calls to the AI gateway or a customer environment (`Authorization: Bearer …`).
#[tauri::command]
pub async fn account_access_token() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let (config, store) = opslag();
        access_token(&config, &store)
    })
    .await
    .map_err(|e| e.to_string())?
}
