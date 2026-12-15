//! Extra papierformaten van de virtuele printer "Open PDF Printer" en de
//! namen waaronder die printer bekend is.
//!
//! De tabel en alles wat de printer en de formaten installeert of weghaalt
//! staan in de crate `open-pdf-printer`; deze module geeft ze door onder de
//! namen die de rest van de app gebruikt:
//! - `print_instelling::Papier` haalt de maten van A1, A0 en de verlengde
//!   vellen (A3L, A2L, A1L, A0L) uit `FORMULIEREN` voor het eigen printpad;
//! - `install_virtual_printer` / `remove_virtual_printer` (lib.rs) en het
//!   installatieprogramma (`nsis/hooks.nsh`) starten het hoofdprogramma met
//!   `--printer install|upgrade|remove`. Dat zet dezelfde maten als formulier
//!   op de printserver, zodat ándere programma's ze in hun printdialoog
//!   kunnen kiezen bij elke printer waarvan de driver formulieren van de
//!   printserver aanneemt. Er draait daarbij geen script.
//!
//! Grens van de ingebouwde pdf-driver (gemeten op Windows 11 build 26200):
//! zijn papierlijst ligt vast. Zijn PrintDeviceCapabilities kennen geen eigen
//! papiermaat, en een eigen maat in de DEVMODE negeert hij. A1 en A0 biedt hij
//! zelf aan ("ISOA1", "ISOA0"); de verlengde vellen kan hij niet maken. Of hij
//! een formulier van de printserver toch in zijn lijst opneemt is alleen met
//! beheerdersrechten vast te stellen: `scripts/open-pdf-printer-forms.ps1`
//! laat het zien. Voor plotters en andere printers met eigen papiermaten
//! werken de formulieren wel; het printpad van de app valt waar een vel niet
//! kan terug op het papier van de printer en meldt dat in de printdialoog.

pub use open_pdf_printer::{
    formulier, Formulier, Installatie, DRIVERNAAM, FORMULIEREN, OUDE_PRINTERNAAM, POORT_DIALOOG, PRINTERNAAM,
    REGISTERSLEUTEL, VERLENGING_MM,
};
