// Which helper files are missing next to the app, compiled without Tauri so
// its tests run natively (the tests of the app crate itself do not run in CI).
#[allow(dead_code)]
#[path = "../../../src-tauri/src/render_helpers.rs"]
mod render_helpers;
