// The choice of the trusted updater key, compiled without Tauri so its tests
// run natively (the tests of the app crate itself do not run in CI).
#[allow(dead_code)]
#[path = "../../../src-tauri/src/updater_sleutels.rs"]
mod updater_sleutels;
