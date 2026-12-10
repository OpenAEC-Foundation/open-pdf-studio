//! Which trusted key belongs to an update (two updater keys side by side).
//!
//! The app trusts the public key in `tauri.conf.json` (`plugins.updater.pubkey`)
//! and the extra keys in `updater-trusted-keys.json`. That makes it possible to
//! move the releases to a new signing key without stranding installations:
//! first ship a version that trusts both keys, then sign with the new one, and
//! remove the old key from the app months later.
//!
//! A minisign signature and a minisign public key both carry the 8 byte id of
//! the key. This module only uses that id to choose WHICH trusted key to hand
//! to the updater; it does not verify anything. The signature itself is
//! checked by the updater plugin against the whole public key, after the
//! download. A forged key id therefore only selects a key that then fails the
//! real check.
//!
//! No Tauri types here, so the tests also run in
//! `scripts/updater-native-tests`.

use base64::Engine;

const EXTRA_SLEUTELS_JSON: &str = include_str!("../updater-trusted-keys.json");

fn b64(tekst: &str) -> Option<Vec<u8>> {
    base64::engine::general_purpose::STANDARD.decode(tekst.trim()).ok()
}

/// The payload line of a minisign file as Tauri stores it: base64 of the text
/// "untrusted comment: ...\n<base64 payload>\n...".
fn payload(verpakt: &str) -> Option<Vec<u8>> {
    let tekst = String::from_utf8(b64(verpakt)?).ok()?;
    let regel = tekst
        .lines()
        .map(str::trim)
        .find(|r| !r.is_empty() && !r.to_ascii_lowercase().starts_with("untrusted comment:"))?;
    b64(regel)
}

/// The key id in a public key: 2 bytes algorithm, 8 bytes id, 32 bytes key.
pub fn sleutel_id(pubkey: &str) -> Option<[u8; 8]> {
    let ruw = payload(pubkey)?;
    if ruw.len() != 42 || &ruw[0..2] != b"Ed" {
        return None;
    }
    ruw[2..10].try_into().ok()
}

/// The key id in a signature: 2 bytes algorithm, 8 bytes id, 64 bytes signature.
pub fn handtekening_id(handtekening: &str) -> Option<[u8; 8]> {
    let ruw = payload(handtekening)?;
    if ruw.len() != 74 || !(&ruw[0..2] == b"Ed" || &ruw[0..2] == b"ED") {
        return None;
    }
    ruw[2..10].try_into().ok()
}

/// The trusted key this signature says it was made with, or `None` when the
/// signature is malformed or names a key the app does not trust.
pub fn kies_sleutel<'a>(handtekening: &str, sleutels: &'a [String]) -> Option<&'a str> {
    let id = handtekening_id(handtekening)?;
    sleutels
        .iter()
        .map(String::as_str)
        .find(|s| sleutel_id(s) == Some(id))
}

/// The extra trusted keys from `updater-trusted-keys.json`. Entries that are
/// not a minisign public key are left out, so a typing error cannot widen
/// what the app trusts.
pub fn extra_sleutels() -> Vec<String> {
    lees_extra_sleutels(EXTRA_SLEUTELS_JSON)
}

fn lees_extra_sleutels(json: &str) -> Vec<String> {
    let waarde: serde_json::Value = match serde_json::from_str(json) {
        Ok(w) => w,
        Err(_) => return Vec::new(),
    };
    waarde
        .get("keys")
        .and_then(|k| k.as_array())
        .map(|lijst| {
            lijst
                .iter()
                .filter_map(|s| s.as_str())
                .map(str::trim)
                .filter(|s| sleutel_id(s).is_some())
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default()
}

/// All trusted keys: the configured key first, then the extra ones, without
/// repeats.
pub fn vertrouwde_sleutels(config_sleutel: &str, extra: Vec<String>) -> Vec<String> {
    let mut alle = vec![config_sleutel.trim().to_string()];
    for s in extra {
        if !alle.contains(&s) {
            alle.push(s);
        }
    }
    alle
}

#[cfg(test)]
mod tests {
    use super::*;

    // Throwaway keys made with `tauri signer generate`, and a signature made
    // with each of them. Key C is not in any list.
    const PUB_A: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEJBNkQ2QTY5QzJDOTc3QzYKUldUR2Q4bkNhV3B0dWd4bG4xaWorQTcvemhla3JYMlJURnZtUmVBeEFKVHNGQVhmS05yTHBJWlgK";
    const SIG_A: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVUR2Q4bkNhV3B0dWtvRmI3b2V0ak9zdkRkdWV0ejFNRktsYzRpcWUvM0FPNkluOHFlTXpmNUo5REFXUWcybnpUMjRCaTZGR0ZzN0VXanF2cjFkcTRMU1E5OWQ1U2tJMmdNPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk2ODg5NTk0CWZpbGU6YS5iaW4KYTNubzh5OEZpQkp1WXdXeVh0VHJ4NFo0ZlRiMHhNc2FZb3ZmbHhWRWdZa1ZvWXRQUW5HdXIxRHdidnBkTHRVaUpodlFCYTlXaGhmUld4Sm5mVlNRRHc9PQo=";
    const PUB_B: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEUxRDA5MjBCNDhGMjY0NzYKUldSMlpQSklDNUxRNFlDREdNTmNOTTdZWDZaZFFBYm5lNDJIRWZGVUlHbE1LTlE2MFBvbkV5ZVQK";
    const SIG_B: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVSMlpQSklDNUxRNFhOUWJzNVhVZHNmTDRZRlZZQzV6MTJNUHFkTEFkRXFxZDVKa1NPd0Zud0pJbUMxbFg5UnE3bWNYamtnVmNJUVRDUyszYXNxN3hDS0FHbnM2Y1Q1cGdJPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk2ODg5NTk1CWZpbGU6Yi5iaW4KaENoL2FZTGxEOHp0Nkh2dExiYzk1SW5LK1doVDl0eXZkdjBVL1ZGbUVGNmZMQW9sOGtvdUFkaGR1YXIzQ2poRXc1N1Z6WHZib2ZZeGhzL2VkVUszQXc9PQo=";
    const SIG_C: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVRZU1YbkZaTERnT2M2SjhpZ1hRUVRlb1JMWUwvcVpOZWx1cHRKV1dERXgydzF4QmJSMzJDeFIycW5NbkF2RDFNUHBpL3R1cEg3M09jWkRkWSs1d1laZ2FCYy9hZGwvT3dNPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk2ODg5NTk1CWZpbGU6Yy5iaW4KdGtDVktRSjdLS1VKYW5zS0R1aGExb2oza3ljUm11d0djZ2VNdFpiVDdPbzJXdWFwb2p6c2VSV1Q0LzBLRDc3V1FkLytzbXJpNmFlcDJvTzZOV25BQ1E9PQo=";

    fn beide() -> Vec<String> {
        vec![PUB_A.to_string(), PUB_B.to_string()]
    }

    #[test]
    fn key_and_signature_carry_the_same_id() {
        assert!(sleutel_id(PUB_A).is_some());
        assert_eq!(sleutel_id(PUB_A), handtekening_id(SIG_A));
        assert_eq!(sleutel_id(PUB_B), handtekening_id(SIG_B));
        assert_ne!(sleutel_id(PUB_A), sleutel_id(PUB_B));
    }

    #[test]
    fn a_signature_of_the_current_key_selects_the_current_key() {
        assert_eq!(kies_sleutel(SIG_A, &beide()), Some(PUB_A));
    }

    #[test]
    fn a_signature_of_the_second_key_selects_the_second_key() {
        assert_eq!(kies_sleutel(SIG_B, &beide()), Some(PUB_B));
    }

    #[test]
    fn a_signature_of_an_unknown_key_selects_nothing() {
        assert_eq!(kies_sleutel(SIG_C, &beide()), None);
    }

    #[test]
    fn with_one_trusted_key_the_other_key_is_refused() {
        let alleen_a = vec![PUB_A.to_string()];
        assert_eq!(kies_sleutel(SIG_A, &alleen_a), Some(PUB_A));
        assert_eq!(kies_sleutel(SIG_B, &alleen_a), None);
    }

    #[test]
    fn a_malformed_signature_selects_nothing() {
        for kapot in ["", "niet-base64!", "aGFsbG8=", PUB_A] {
            assert_eq!(kies_sleutel(kapot, &beide()), None, "{kapot}");
        }
    }

    #[test]
    fn the_extra_key_list_keeps_only_real_public_keys() {
        let json = format!(r#"{{"keys": ["{PUB_B}", "geen sleutel", 7, "{SIG_A}"]}}"#);
        assert_eq!(lees_extra_sleutels(&json), vec![PUB_B.to_string()]);
        assert!(lees_extra_sleutels("{}").is_empty());
        assert!(lees_extra_sleutels("kapot").is_empty());
        assert!(lees_extra_sleutels(r#"{"keys": []}"#).is_empty());
    }

    #[test]
    fn the_shipped_extra_key_file_parses() {
        // Every entry in the shipped file must be a public key: a wrong entry
        // would silently be left out, and the release that relies on it would
        // strand the installations.
        let waarde: serde_json::Value = serde_json::from_str(EXTRA_SLEUTELS_JSON).unwrap();
        let aantal = waarde["keys"].as_array().unwrap().len();
        assert_eq!(extra_sleutels().len(), aantal);
    }

    #[test]
    fn trusted_keys_start_with_the_configured_key_and_have_no_repeats() {
        let alle = vertrouwde_sleutels(PUB_A, vec![PUB_A.to_string(), PUB_B.to_string()]);
        assert_eq!(alle, beide());
    }
}
