//! Update check that accepts either of the trusted updater keys.
//!
//! The updater plugin verifies a download with one public key: the key of the
//! `Updater` that found the update. Its own check always uses the key from
//! `tauri.conf.json`. This command does the same check, looks at which trusted
//! key the announced signature names (see `updater_sleutels`), and when that
//! is not the configured key it asks again with that key, so the update the
//! frontend gets back is verified against the right one.
//!
//! Only the check is ours. The frontend wraps the result in the plugin's own
//! `Update` object, so downloading, verifying and installing stay in the
//! plugin, unchanged.

use serde::Serialize;
use tauri::{Manager, ResourceId, Runtime, Webview};
use tauri_plugin_updater::{Update, UpdaterBuilder, UpdaterExt};

use crate::updater_sleutels::{extra_sleutels, handtekening_id, kies_sleutel, vertrouwde_sleutels};

/// What the frontend shows when an update is signed with a key this version
/// does not trust. The frontend recognises the prefix.
pub const ONBEKENDE_SLEUTEL: &str = "update-unknown-signing-key";

/// The same shape as the metadata of the plugin's own check, so the frontend
/// can hand it to the plugin's `Update` class.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateGegevens {
    rid: ResourceId,
    current_version: String,
    version: String,
    date: Option<String>,
    body: Option<String>,
    raw_json: serde_json::Value,
}

fn fout(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn config_sleutel<R: Runtime>(webview: &Webview<R>) -> Result<String, String> {
    webview
        .config()
        .plugins
        .0
        .get("updater")
        .and_then(|u| u.get("pubkey"))
        .and_then(|p| p.as_str())
        .map(|p| p.trim().to_string())
        .filter(|p| !p.is_empty())
        .ok_or_else(|| "the updater has no public key configured".to_string())
}

/// Trial set-up for a debug build only: another endpoint and other trusted
/// keys from the environment, so the two-key path can be exercised against a
/// local feed with throwaway keys. A release build has no such override: what
/// it trusts is compiled in.
#[cfg(debug_assertions)]
fn proef() -> Option<(tauri::Url, Vec<String>)> {
    let eindpunt = std::env::var("OPDS_UPDATER_PROEF_ENDPOINT").ok()?;
    let sleutels: Vec<String> = std::env::var("OPDS_UPDATER_PROEF_SLEUTELS")
        .ok()?
        .split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    let url = tauri::Url::parse(&eindpunt).ok()?;
    (!sleutels.is_empty()).then_some((url, sleutels))
}

#[cfg(not(debug_assertions))]
fn proef() -> Option<(tauri::Url, Vec<String>)> {
    None
}

fn bouwer<R: Runtime>(
    webview: &Webview<R>,
    eindpunt: &Option<tauri::Url>,
    sleutel: Option<&str>,
) -> Result<UpdaterBuilder, String> {
    let mut b = webview.updater_builder();
    if let Some(url) = eindpunt {
        b = b.endpoints(vec![url.clone()]).map_err(fout)?;
    }
    if let Some(s) = sleutel {
        b = b.pubkey(s);
    }
    Ok(b)
}

async fn controleer<R: Runtime>(
    webview: &Webview<R>,
    eindpunt: &Option<tauri::Url>,
    sleutel: Option<&str>,
) -> Result<Option<Update>, String> {
    bouwer(webview, eindpunt, sleutel)?
        .build()
        .map_err(fout)?
        .check()
        .await
        .map_err(fout)
}

/// Check for an update and return it bound to the trusted key that signed it.
#[tauri::command]
pub async fn check_update_trusted<R: Runtime>(
    webview: Webview<R>,
) -> Result<Option<UpdateGegevens>, String> {
    // Same conditions as the registration of the updater plugin in lib.rs:
    // without the plugin there is no updater state to build on.
    if crate::beheerd::is_beheerd() || crate::linux_runtime::running_in_flatpak() {
        return Err("updates are managed outside the app".to_string());
    }

    let (eindpunt, standaard, sleutels) = match proef() {
        Some((url, sleutels)) => (Some(url), sleutels[0].clone(), sleutels),
        None => {
            let standaard = config_sleutel(&webview)?;
            let sleutels = vertrouwde_sleutels(&standaard, extra_sleutels());
            (None, standaard, sleutels)
        }
    };
    // In the trial the first trial key stands in for the configured one.
    let eerste_sleutel = eindpunt.is_some().then_some(standaard.as_str());

    let Some(update) = controleer(&webview, &eindpunt, eerste_sleutel).await? else {
        return Ok(None);
    };
    let Some(gekozen) = kies_sleutel(&update.signature, &sleutels) else {
        return Err(format!(
            "{ONBEKENDE_SLEUTEL}: version {} is signed with a key this version does not trust",
            update.version
        ));
    };

    let update = if gekozen == standaard {
        update
    } else {
        // Ask again with the chosen key: an `Update` verifies with the key of
        // the updater that produced it, and that cannot be changed afterwards.
        let opnieuw = controleer(&webview, &eindpunt, Some(gekozen))
            .await?
            .ok_or_else(|| "the update was withdrawn while checking".to_string())?;
        // The feed may have moved on between the two requests; the key must
        // still be the one this second answer names.
        if handtekening_id(&opnieuw.signature) != handtekening_id(&update.signature) {
            return Err("the update changed while checking; try again".to_string());
        }
        opnieuw
    };

    Ok(Some(UpdateGegevens {
        current_version: update.current_version.clone(),
        version: update.version.clone(),
        date: update
            .raw_json
            .get("pub_date")
            .and_then(|d| d.as_str())
            .map(str::to_string),
        body: update.body.clone(),
        raw_json: update.raw_json.clone(),
        rid: webview.resources_table().add(update),
    }))
}
