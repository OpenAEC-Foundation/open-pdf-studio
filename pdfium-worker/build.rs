// Name and version in the Windows file properties. A program without them is an
// anonymous file to virus scanners, which then judge it more harshly (#1418).
fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }
    let mut res = tauri_winres::WindowsResource::new();
    res.set("CompanyName", "OpenAEC Foundation")
        .set("ProductName", "Open PDF Studio")
        .set("FileDescription", "Open PDF Studio page renderer")
        .set("OriginalFilename", "pdfium-worker.exe")
        .set("InternalName", "pdfium-worker.exe")
        .set("LegalCopyright", "OpenAEC Foundation, LGPL-3.0-or-later");
    // Not fatal: a cross build without a resource compiler still gives a working
    // program. The release workflow checks that the information is there.
    if let Err(e) = res.compile() {
        println!("cargo:warning=no version information in pdfium-worker.exe: {e}");
    }
}
