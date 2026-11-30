//! The main window, made in code, so it can answer `window.open()` (#1331).
//!
//! WebView2 only asks the host about a new window when the webview was built
//! with a new-window handler, and that handler can only be attached to a
//! window that is built in code, not to one made from the configuration file.
//! So "main" gets `create: false` (set in `lib.rs`) and is built here from that
//! same configuration entry, with the handler added.
//!
//! The handler allows exactly one case: a blank pop-up (`about:blank`), one at
//! a time, opened by the page itself from a click. An extension uses it to move
//! a panel out of the app onto another screen; the pop-up shares the page
//! context of its opener, so the panel keeps its handlers and state. Links with
//! a target, other addresses and a second pop-up are refused as before.

use tauri::webview::NewWindowResponse;
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

/// The label of the pop-up. One at a time, and the window-state plugin leaves
/// it alone (see `venstertoestand::herstel_plugin`).
pub const POPUP_LABEL: &str = "extensie-venster";

/// Build the main window from its configuration entry, with the new-window
/// handler. Call first in `setup`.
pub fn maak(app: &tauri::AppHandle) -> tauri::Result<()> {
    let Some(config) = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == "main")
        .cloned()
    else {
        return Ok(());
    };
    let handle = app.clone();
    WebviewWindowBuilder::from_config(app, &config)?
        .on_new_window(move |url, features| {
            if url.as_str() != "about:blank" || handle.get_webview_window(POPUP_LABEL).is_some() {
                return NewWindowResponse::Deny;
            }
            match WebviewWindowBuilder::new(&handle, POPUP_LABEL, WebviewUrl::External(url))
                .window_features(features)
                .title("Open PDF Studio")
                // No title bar: the page inside is a panel with its own bar, and
                // moves the window by it.
                .decorations(false)
                .shadow(true)
                .build()
            {
                Ok(window) => NewWindowResponse::Create { window },
                Err(e) => {
                    log::warn!("[venster] pop-up could not be made: {e}");
                    NewWindowResponse::Deny
                }
            }
        })
        .build()?;
    Ok(())
}
