//! Sign in with the OpenAEC account (docs/openaec-account.md), shared by every OpenAEC tool: the Tauri template
//! (`style-book/project-templates/Tauri+React/src-tauri/src/account.rs`) and the native apps with `openaec-ui`
//! (`design::account` draws the button and the window). This crate has no user interface.
//!
//! The user signs in once in the system browser at the OpenAEC cloud (OIDC authorization code with PKCE, RFC 8252).
//! The browser comes back to a loopback address on this computer, the app exchanges the code at the token endpoint
//! and keeps the tokens in the credential store of the operating system (Windows Credential Manager, macOS Keychain,
//! Secret Service on Linux). Every OpenAEC tool uses the same entry, so signing in once signs in every tool.
//! Tokens never go to the webview: the frontend gets the name, the e-mail address and the environments.
//!
//! The cloud has one public client for all desktop tools, `tools` (openaec-bench `openaec_cloud/tools_clients.py`),
//! with the redirect URI `http://localhost:8765/terug` and the scopes `openid email profile ai`.

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

pub const DEFAULT_CLOUD: &str = "https://cloud.open-aec.eu";
const CLIENT_ID: &str = "tools";
const REDIRECT_PORT: u16 = 8765;
const REDIRECT_PATH: &str = "/terug";
const SCOPES: &str = "openid email profile ai";
/// Same service for every OpenAEC tool: one sign-in for all of them.
const KEYRING_SERVICE: &str = "eu.openaec.account";
const LOGIN_TIMEOUT: Duration = Duration::from_secs(300);
/// Refresh this long before the access token (15 minutes) runs out.
const REFRESH_MARGIN_SECS: u64 = 60;

// ── Configuration ──────────────────────────────────────────────────────

#[derive(Clone, Debug)]
pub struct Config {
    /// The cloud that issues the tokens, without a trailing slash.
    pub cloud: String,
    pub client_id: String,
    pub port: u16,
}

impl Config {
    /// `OPENAEC_CLOUD_URL` points a development build at another cloud (such as the local bench).
    pub fn from_env() -> Self {
        let cloud = std::env::var("OPENAEC_CLOUD_URL")
            .ok()
            .map(|v| v.trim().trim_end_matches('/').to_string())
            .filter(|v| v.starts_with("https://") || v.starts_with("http://"))
            .unwrap_or_else(|| DEFAULT_CLOUD.to_string());
        Self { cloud, client_id: CLIENT_ID.into(), port: REDIRECT_PORT }
    }

    pub fn redirect_uri(&self) -> String {
        format!("http://localhost:{}{}", self.port, REDIRECT_PATH)
    }

    fn method(&self, name: &str) -> String {
        format!("{}/api/method/{}", self.cloud, name)
    }

    pub fn authorize_url(&self, challenge: &str, state: &str) -> String {
        let query = [
            ("client_id", self.client_id.as_str()),
            ("response_type", "code"),
            ("scope", SCOPES),
            ("redirect_uri", &self.redirect_uri()),
            ("code_challenge", challenge),
            ("code_challenge_method", "S256"),
            ("state", state),
        ]
        .iter()
        .map(|(k, v)| format!("{}={}", k, urlencoding::encode(v)))
        .collect::<Vec<_>>()
        .join("&");
        format!("{}?{}", self.method("frappe.integrations.oauth2.authorize"), query)
    }

    fn token_url(&self) -> String {
        self.method("frappe.integrations.oauth2.get_token")
    }

    fn revoke_url(&self) -> String {
        self.method("frappe.integrations.oauth2.revoke_token")
    }

    fn keyring_user(&self) -> String {
        self.cloud.split("://").nth(1).unwrap_or(&self.cloud).to_string()
    }
}

// ── PKCE (RFC 7636) ────────────────────────────────────────────────────

fn random_token() -> String {
    let mut bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

pub fn challenge_for(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

// ── Tokens and the account ─────────────────────────────────────────────

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Tokens {
    pub access_token: String,
    pub refresh_token: Option<String>,
    /// Unix seconds.
    pub expires_at: u64,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Environment {
    pub host: String,
    #[serde(default)]
    pub soort: Option<String>,
}

#[derive(Clone, Debug, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub signed_in: bool,
    pub name: Option<String>,
    pub email: Option<String>,
    pub environments: Vec<Environment>,
    pub cloud: String,
}

#[derive(Deserialize)]
struct Claims {
    name: Option<String>,
    email: Option<String>,
    #[serde(default)]
    omgevingen: Vec<Environment>,
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// The claims of the access token, for display only: the token came straight from the cloud over TLS, and the cloud
/// and the AI gateway check the signature when the token is used.
fn claims_of(jwt: &str) -> Option<Claims> {
    let payload = jwt.split('.').nth(1)?;
    serde_json::from_slice(&URL_SAFE_NO_PAD.decode(payload.trim_end_matches('=')).ok()?).ok()
}

pub fn account_of(config: &Config, tokens: Option<&Tokens>) -> Account {
    let claims = tokens.and_then(|t| claims_of(&t.access_token));
    match claims {
        Some(c) => Account {
            signed_in: true,
            name: c.name.filter(|n| !n.is_empty()),
            email: c.email,
            environments: c.omgevingen,
            cloud: config.cloud.clone(),
        },
        None => Account { cloud: config.cloud.clone(), ..Default::default() },
    }
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    refresh_token: Option<String>,
    expires_in: Option<u64>,
}

#[derive(Deserialize)]
struct TokenError {
    error: String,
}

fn into_tokens(response: TokenResponse, previous_refresh: Option<String>) -> Tokens {
    Tokens {
        access_token: response.access_token,
        refresh_token: response.refresh_token.or(previous_refresh),
        expires_at: now() + response.expires_in.unwrap_or(900),
    }
}

fn post_token(config: &Config, form: &[(&str, &str)]) -> Result<TokenResponse, String> {
    let response = ureq::post(&config.token_url())
        .timeout(Duration::from_secs(20))
        .send_form(form);
    match response {
        Ok(r) => r.into_json::<TokenResponse>().map_err(|e| format!("unreadable token response: {e}")),
        Err(ureq::Error::Status(_, r)) => {
            let error = r.into_json::<TokenError>().map(|e| e.error).unwrap_or_else(|_| "token_error".into());
            Err(error)
        }
        Err(e) => Err(format!("offline: {e}")),
    }
}

// ── Where the tokens live ──────────────────────────────────────────────

pub trait Store: Send + Sync {
    fn load(&self) -> Option<Tokens>;
    fn save(&self, tokens: &Tokens) -> Result<(), String>;
    fn clear(&self) -> Result<(), String>;
}

/// The credential store of the operating system, shared by all OpenAEC tools.
///
/// Windows keeps at most 2560 bytes per credential, and the password is stored as UTF-16: 1280 characters. A signed
/// access token with a refresh token is longer than that. Such tokens are split: the main entry holds
/// `{"parts":n}` and the entries `<user>#1` … `<user>#n` hold the pieces. Tokens that fit stay in the main entry
/// as before, so a store written by an earlier version is read as it is.
pub struct KeyringStore {
    user: String,
}

/// Characters per piece: well below the 1280 UTF-16 code units of a Windows credential. The JSON of the tokens is
/// ASCII (base64url and digits), so a character is one code unit.
pub const PART_CHARS: usize = 1000;

#[derive(Serialize, Deserialize)]
struct Parts {
    parts: usize,
}

/// The pieces of a stored value: one when it fits, otherwise pieces of at most `size` characters.
pub fn split_secret(value: &str, size: usize) -> Vec<String> {
    let chars: Vec<char> = value.chars().collect();
    if chars.len() <= size {
        return vec![value.to_string()];
    }
    chars.chunks(size).map(|c| c.iter().collect()).collect()
}

impl KeyringStore {
    pub fn new(config: &Config) -> Self {
        Self { user: config.keyring_user() }
    }

    fn entry_named(&self, user: &str) -> Result<keyring::Entry, String> {
        keyring::Entry::new(KEYRING_SERVICE, user).map_err(|e| format!("credential store: {e}"))
    }

    fn entry(&self) -> Result<keyring::Entry, String> {
        self.entry_named(&self.user)
    }

    fn part(&self, n: usize) -> Result<keyring::Entry, String> {
        self.entry_named(&format!("{}#{n}", self.user))
    }

    fn delete(entry: keyring::Entry) -> Result<bool, String> {
        match entry.delete_credential() {
            Ok(()) => Ok(true),
            Err(keyring::Error::NoEntry) => Ok(false),
            Err(e) => Err(format!("credential store: {e}")),
        }
    }

    /// Remove the pieces from `first` on, up to the first one that is not there.
    fn delete_parts_from(&self, first: usize) -> Result<(), String> {
        let mut n = first;
        while Self::delete(self.part(n)?)? {
            n += 1;
        }
        Ok(())
    }
}

impl Store for KeyringStore {
    fn load(&self) -> Option<Tokens> {
        let main = self.entry().ok()?.get_password().ok()?;
        if let Ok(tokens) = serde_json::from_str::<Tokens>(&main) {
            return Some(tokens);
        }
        let parts: Parts = serde_json::from_str(&main).ok()?;
        let mut json = String::new();
        for n in 1..=parts.parts {
            json.push_str(&self.part(n).ok()?.get_password().ok()?);
        }
        serde_json::from_str(&json).ok()
    }

    fn save(&self, tokens: &Tokens) -> Result<(), String> {
        let json = serde_json::to_string(tokens).map_err(|e| e.to_string())?;
        let pieces = split_secret(&json, PART_CHARS);
        let store = |entry: keyring::Entry, value: &str| entry.set_password(value).map_err(|e| format!("credential store: {e}"));
        if pieces.len() == 1 {
            store(self.entry()?, &json)?;
            return self.delete_parts_from(1);
        }
        // Pieces first, the main entry last: another tool reading in between still finds the old, complete value.
        for (i, piece) in pieces.iter().enumerate() {
            store(self.part(i + 1)?, piece)?;
        }
        self.delete_parts_from(pieces.len() + 1)?;
        let header = serde_json::to_string(&Parts { parts: pieces.len() }).map_err(|e| e.to_string())?;
        store(self.entry()?, &header)
    }

    fn clear(&self) -> Result<(), String> {
        Self::delete(self.entry()?)?;
        self.delete_parts_from(1)
    }
}

/// In memory, for tests.
#[derive(Default)]
pub struct MemoryStore(Mutex<Option<Tokens>>);

impl Store for MemoryStore {
    fn load(&self) -> Option<Tokens> {
        self.0.lock().ok()?.clone()
    }

    fn save(&self, tokens: &Tokens) -> Result<(), String> {
        *self.0.lock().map_err(|e| e.to_string())? = Some(tokens.clone());
        Ok(())
    }

    fn clear(&self) -> Result<(), String> {
        *self.0.lock().map_err(|e| e.to_string())? = None;
        Ok(())
    }
}

// ── The loopback redirect ──────────────────────────────────────────────

#[derive(Debug, PartialEq)]
pub enum Callback {
    Code(String),
    Denied(String),
    /// Another request (favicon, wrong state): answer it and keep waiting.
    Ignore,
}

/// Reads `GET /terug?code=…&state=…` from the first line of an HTTP request.
pub fn parse_callback(request_line: &str, expected_state: &str) -> Callback {
    let target = request_line.split_whitespace().nth(1).unwrap_or("");
    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    if path != REDIRECT_PATH {
        return Callback::Ignore;
    }
    let mut code = None;
    let mut state = None;
    let mut error = None;
    for pair in query.split('&') {
        let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
        let value = urlencoding::decode(&value.replace('+', " ")).map(|v| v.into_owned()).unwrap_or_default();
        match key {
            "code" => code = Some(value),
            "state" => state = Some(value),
            "error" => error = Some(value),
            _ => {}
        }
    }
    if state.as_deref() != Some(expected_state) {
        return Callback::Ignore;
    }
    match (code, error) {
        (_, Some(e)) => Callback::Denied(e),
        (Some(c), None) if !c.is_empty() => Callback::Code(c),
        _ => Callback::Denied("no_code".into()),
    }
}

fn page(title: &str, text: &str) -> String {
    format!(
        "<!doctype html><html><head><meta charset=\"utf-8\"><title>{title}</title><style>\
         body{{font-family:system-ui,sans-serif;background:#f6f5f2;color:#1f2933;display:grid;place-items:center;height:100vh;margin:0}}\
         main{{background:#fff;padding:32px 40px;border-radius:8px;box-shadow:0 2px 12px rgba(0,0,0,.08);max-width:420px}}\
         h1{{font-size:20px;margin:0 0 8px;color:#d97706}}p{{margin:0;line-height:1.5}}</style></head>\
         <body><main><h1>{title}</h1><p>{text}</p></main></body></html>"
    )
}

fn respond(mut stream: TcpStream, html: &str) {
    let _ = write!(
        stream,
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\n\r\n{}",
        html.len(),
        html
    );
}

fn read_request_line(stream: &mut TcpStream) -> String {
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let mut buf = [0u8; 4096];
    let n = stream.read(&mut buf).unwrap_or(0);
    String::from_utf8_lossy(&buf[..n]).lines().next().unwrap_or("").to_string()
}

/// Listens on localhost (IPv4 and, if possible, IPv6) until the browser comes back, the user cancels or time runs out.
fn wait_for_code(listeners: &[TcpListener], state: &str, cancel: &AtomicBool, dutch: bool) -> Result<String, String> {
    let deadline = Instant::now() + LOGIN_TIMEOUT;
    loop {
        if cancel.load(Ordering::SeqCst) {
            return Err("cancelled".into());
        }
        if Instant::now() > deadline {
            return Err("timeout".into());
        }
        for listener in listeners {
            if let Ok((mut stream, _)) = listener.accept() {
                let line = read_request_line(&mut stream);
                match parse_callback(&line, state) {
                    Callback::Code(code) => {
                        let (title, text) = if dutch {
                            ("Je bent ingelogd", "Je kunt dit tabblad sluiten en verdergaan in de app.")
                        } else {
                            ("You are signed in", "You can close this tab and continue in the app.")
                        };
                        respond(stream, &page(title, text));
                        return Ok(code);
                    }
                    Callback::Denied(error) => {
                        let (title, text) = if dutch {
                            ("Niet ingelogd", "Het inloggen is afgebroken. Ga terug naar de app om het opnieuw te proberen.")
                        } else {
                            ("Not signed in", "Signing in was cancelled. Go back to the app to try again.")
                        };
                        respond(stream, &page(title, text));
                        return Err(error);
                    }
                    Callback::Ignore => respond(stream, ""),
                }
            }
        }
        std::thread::sleep(Duration::from_millis(100));
    }
}

fn bind(port: u16) -> Result<Vec<TcpListener>, String> {
    let mut listeners = Vec::new();
    for address in [format!("127.0.0.1:{port}"), format!("[::1]:{port}")] {
        if let Ok(listener) = TcpListener::bind(&address) {
            listener.set_nonblocking(true).map_err(|e| e.to_string())?;
            listeners.push(listener);
        }
    }
    if listeners.is_empty() {
        return Err("port_in_use".into());
    }
    Ok(listeners)
}

// ── The flows ──────────────────────────────────────────────────────────

/// The complete sign-in: open the browser, wait for the code, exchange it, store the tokens.
pub fn sign_in(
    config: &Config,
    store: &dyn Store,
    open_browser: &dyn Fn(&str) -> Result<(), String>,
    cancel: &AtomicBool,
    dutch: bool,
) -> Result<Account, String> {
    let listeners = bind(config.port)?;
    let verifier = random_token();
    let state = random_token();
    open_browser(&config.authorize_url(&challenge_for(&verifier), &state))?;
    let code = wait_for_code(&listeners, &state, cancel, dutch)?;
    drop(listeners);
    let redirect = config.redirect_uri();
    let response = post_token(
        config,
        &[
            ("grant_type", "authorization_code"),
            ("code", &code),
            ("redirect_uri", &redirect),
            ("client_id", &config.client_id),
            ("code_verifier", &verifier),
        ],
    )?;
    let tokens = into_tokens(response, None);
    store.save(&tokens)?;
    Ok(account_of(config, Some(&tokens)))
}

/// A valid access token (for the AI gateway or a customer environment), refreshed when it is about to expire.
/// Another tool may have refreshed the shared entry first (a refresh token works once): then that one is used.
pub fn access_token(config: &Config, store: &dyn Store) -> Result<String, String> {
    let tokens = store.load().ok_or("signed_out")?;
    if tokens.expires_at > now() + REFRESH_MARGIN_SECS {
        return Ok(tokens.access_token);
    }
    let refresh = tokens.refresh_token.clone().ok_or("signed_out")?;
    match post_token(
        config,
        &[("grant_type", "refresh_token"), ("refresh_token", &refresh), ("client_id", &config.client_id)],
    ) {
        Ok(response) => {
            let fresh = into_tokens(response, Some(refresh));
            store.save(&fresh)?;
            Ok(fresh.access_token)
        }
        Err(error) if error == "invalid_grant" => match store.load() {
            Some(other) if other.refresh_token.as_deref() != Some(refresh.as_str()) && other.expires_at > now() => {
                Ok(other.access_token)
            }
            _ => {
                store.clear()?;
                Err("signed_out".into())
            }
        },
        Err(error) => Err(error),
    }
}

/// Signs out in every OpenAEC tool on this computer, and revokes the refresh token at the cloud (best effort).
pub fn sign_out(config: &Config, store: &dyn Store) -> Result<Account, String> {
    if let Some(refresh) = store.load().and_then(|t| t.refresh_token) {
        let _ = ureq::post(&config.revoke_url())
            .timeout(Duration::from_secs(10))
            .send_form(&[("token", &refresh), ("token_type_hint", "refresh_token"), ("client_id", &config.client_id)]);
    }
    store.clear()?;
    Ok(account_of(config, None))
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_value_that_fits_stays_one_piece() {
        assert_eq!(super::split_secret("abc", 1000), vec!["abc".to_string()]);
        assert_eq!(super::split_secret("", 1000), vec![String::new()]);
    }

    #[test]
    fn a_long_value_is_split_and_joins_back() {
        let value: String = (0..2500).map(|i| char::from(b'a' + (i % 26) as u8)).collect();
        let pieces = super::split_secret(&value, super::PART_CHARS);
        assert_eq!(pieces.len(), 3);
        assert!(pieces.iter().all(|p| p.encode_utf16().count() * 2 <= 2560), "every piece fits in a Windows credential");
        assert_eq!(pieces.concat(), value);
    }

    /// The real credential store of this computer, under a service of its own that is removed again.
    /// `cargo test -p openaec-account real_store -- --ignored`
    #[test]
    #[ignore]
    fn real_store_keeps_long_tokens() {
        use super::Store;
        let config = super::Config { cloud: "https://test.invalid".into(), client_id: "tools".into(), port: 8765 };
        let store = super::KeyringStore { user: format!("{}-test", config.keyring_user()) };
        let tokens = super::Tokens { access_token: "x".repeat(2400), refresh_token: Some("r".repeat(300)), expires_at: 42 };
        store.save(&tokens).expect("save");
        assert_eq!(store.load(), Some(tokens.clone()));
        let short = super::Tokens { access_token: "short".into(), refresh_token: None, expires_at: 1 };
        store.save(&short).expect("save short");
        assert_eq!(store.load(), Some(short));
        assert!(store.part(1).unwrap().get_password().is_err(), "old pieces are gone");
        store.clear().expect("clear");
        assert_eq!(store.load(), None);
    }

    use super::*;
    use std::sync::Arc;

    fn jwt(claims: serde_json::Value) -> String {
        format!("eyJhbGciOiJSUzI1NiJ9.{}.handtekening", URL_SAFE_NO_PAD.encode(claims.to_string()))
    }

    /// A tiny token endpoint: answers each POST with the next canned (status, body) and records the form.
    fn token_server(answers: Vec<(u16, String)>) -> (Config, Arc<Mutex<Vec<String>>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let seen = Arc::new(Mutex::new(Vec::new()));
        let log = seen.clone();
        std::thread::spawn(move || {
            for (status, body) in answers {
                let (mut stream, _) = listener.accept().unwrap();
                let mut buf = vec![0u8; 16384];
                let mut request = String::new();
                loop {
                    let n = stream.read(&mut buf).unwrap();
                    request.push_str(&String::from_utf8_lossy(&buf[..n]));
                    if let Some((head, rest)) = request.split_once("\r\n\r\n") {
                        let length = head
                            .lines()
                            .find_map(|l| l.to_lowercase().strip_prefix("content-length:").map(|v| v.trim().parse::<usize>().unwrap()))
                            .unwrap_or(0);
                        if rest.len() >= length {
                            log.lock().unwrap().push(format!("{} {}", head.lines().next().unwrap(), rest));
                            break;
                        }
                    }
                }
                let _ = write!(
                    stream,
                    "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        let config = Config { cloud: format!("http://127.0.0.1:{port}"), client_id: "tools".into(), port: 0 };
        (config, seen)
    }

    fn free_port() -> u16 {
        TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port()
    }

    fn token_body(access: &str, refresh: &str) -> String {
        serde_json::json!({"access_token": access, "refresh_token": refresh, "expires_in": 900, "token_type": "Bearer"}).to_string()
    }

    #[test]
    fn pkce_matches_rfc_7636() {
        assert_eq!(challenge_for("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    }

    #[test]
    fn authorize_url_has_pkce_and_loopback() {
        let config = Config { cloud: DEFAULT_CLOUD.into(), client_id: "tools".into(), port: 8765 };
        let url = config.authorize_url("abc", "xyz");
        assert!(url.starts_with("https://cloud.open-aec.eu/api/method/frappe.integrations.oauth2.authorize?client_id=tools&"));
        assert!(url.contains("redirect_uri=http%3A%2F%2Flocalhost%3A8765%2Fterug"));
        assert!(url.contains("code_challenge=abc&code_challenge_method=S256&state=xyz"));
        assert!(url.contains("scope=openid%20email%20profile%20ai"));
    }

    #[test]
    fn callback_checks_path_and_state() {
        assert_eq!(parse_callback("GET /terug?code=c%2B1&state=s HTTP/1.1", "s"), Callback::Code("c+1".into()));
        assert_eq!(parse_callback("GET /terug?code=c&state=ander HTTP/1.1", "s"), Callback::Ignore);
        assert_eq!(parse_callback("GET /favicon.ico HTTP/1.1", "s"), Callback::Ignore);
        assert_eq!(parse_callback("GET /terug?error=access_denied&state=s HTTP/1.1", "s"), Callback::Denied("access_denied".into()));
        assert_eq!(parse_callback("GET /terug?state=s HTTP/1.1", "s"), Callback::Denied("no_code".into()));
    }

    #[test]
    fn account_reads_the_claims() {
        let config = Config::from_env();
        let token = jwt(serde_json::json!({"name": "Sam", "email": "sam@voorbeeld.nl",
            "omgevingen": [{"host": "3bm", "soort": "Eigenaar"}]}));
        let tokens = Tokens { access_token: token, refresh_token: None, expires_at: 0 };
        let account = account_of(&config, Some(&tokens));
        assert!(account.signed_in);
        assert_eq!(account.name.as_deref(), Some("Sam"));
        assert_eq!(account.environments, vec![Environment { host: "3bm".into(), soort: Some("Eigenaar".into()) }]);
        assert!(!account_of(&config, None).signed_in);
        let broken = Tokens { access_token: "geen-jwt".into(), refresh_token: None, expires_at: 0 };
        assert!(!account_of(&config, Some(&broken)).signed_in);
    }

    #[test]
    fn full_sign_in_through_the_browser() {
        let access = jwt(serde_json::json!({"name": "Proef", "email": "proef@open-aec.com", "omgevingen": []}));
        let (mut config, seen) = token_server(vec![(200, token_body(&access, "ververs-1"))]);
        config.port = free_port();
        let store = MemoryStore::default();
        let cancel = AtomicBool::new(false);
        // The "browser": signs in and follows the redirect with the code and the state.
        let browser = |url: &str| {
            let state = url.split("state=").nth(1).unwrap().to_string();
            let back = format!("http://127.0.0.1:{}/terug?code=de-code&state={}", url_port(url), state);
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(200));
                let body = ureq::get(&back).call().unwrap().into_string().unwrap();
                assert!(body.contains("Je bent ingelogd"));
            });
            Ok(())
        };
        let account = sign_in(&config, &store, &browser, &cancel, true).unwrap();
        assert_eq!(account.email.as_deref(), Some("proef@open-aec.com"));
        assert_eq!(store.load().unwrap().refresh_token.as_deref(), Some("ververs-1"));
        let form = seen.lock().unwrap()[0].clone();
        assert!(form.starts_with("POST /api/method/frappe.integrations.oauth2.get_token"));
        assert!(form.contains("grant_type=authorization_code") && form.contains("code=de-code") && form.contains("client_id=tools"));
        assert!(form.contains("code_verifier=") && !form.contains("client_secret"));
    }

    fn url_port(url: &str) -> u16 {
        let redirect = urlencoding::decode(url.split("redirect_uri=").nth(1).unwrap().split('&').next().unwrap()).unwrap().into_owned();
        redirect.split(':').nth(2).unwrap().split('/').next().unwrap().parse().unwrap()
    }

    #[test]
    fn cancel_stops_waiting() {
        let (mut config, _) = token_server(vec![]);
        config.port = free_port();
        let cancel = AtomicBool::new(true);
        let error = sign_in(&config, &MemoryStore::default(), &|_| Ok(()), &cancel, false).unwrap_err();
        assert_eq!(error, "cancelled");
    }

    #[test]
    fn access_token_refreshes_and_rotates() {
        let fresh = jwt(serde_json::json!({"name": "Proef"}));
        let (config, seen) = token_server(vec![(200, token_body(&fresh, "ververs-2"))]);
        let store = MemoryStore::default();
        store.save(&Tokens { access_token: "oud".into(), refresh_token: Some("ververs-1".into()), expires_at: now() + 10 }).unwrap();
        assert_eq!(access_token(&config, &store).unwrap(), fresh);
        assert_eq!(store.load().unwrap().refresh_token.as_deref(), Some("ververs-2"));
        assert!(seen.lock().unwrap()[0].contains("grant_type=refresh_token&refresh_token=ververs-1&client_id=tools"));
        // Still valid: no new request (the server would not answer it).
        assert_eq!(access_token(&config, &store).unwrap(), fresh);
    }

    #[test]
    fn dead_refresh_token_signs_out() {
        let (config, _) = token_server(vec![(400, r#"{"error":"invalid_grant"}"#.into())]);
        let store = MemoryStore::default();
        store.save(&Tokens { access_token: "oud".into(), refresh_token: Some("dood".into()), expires_at: 0 }).unwrap();
        assert_eq!(access_token(&config, &store).unwrap_err(), "signed_out");
        assert!(store.load().is_none());
    }

    #[test]
    fn sign_out_revokes_and_clears() {
        let (config, seen) = token_server(vec![(200, "{}".into())]);
        let store = MemoryStore::default();
        store.save(&Tokens { access_token: jwt(serde_json::json!({})), refresh_token: Some("r".into()), expires_at: 0 }).unwrap();
        assert!(!sign_out(&config, &store).unwrap().signed_in);
        assert!(store.load().is_none());
        assert!(seen.lock().unwrap()[0].starts_with("POST /api/method/frappe.integrations.oauth2.revoke_token"));
    }
}
