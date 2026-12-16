//! The printer actions without the app, for the quick spooler test in
//! `.github/workflows/printer-installer.yml`. It adds and removes real
//! printers, so only run it on a disposable machine.
fn main() {
    let args: Vec<String> = std::env::args().collect();
    std::process::exit(open_pdf_printer::opdracht_van_opdrachtregel(&args).unwrap_or(2));
}
