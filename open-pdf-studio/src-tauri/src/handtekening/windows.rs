//! Ondertekenen met de persoonlijke Windows-opslag (CurrentUser\My).
//! De lijst leest alleen publieke gegevens. Pas na bevestiging openen we
//! de sleutel. De CSP of KSP verzorgt zelf eventuele pincodevensters.

use super::certificaat::{certificaat_info, CertificaatInfo};
use super::onderteken::{onderteken_bestand_extern, OndertekenFout, Ondertekenopties, Tijdstempelaar};
use sha2::{Digest, Sha256};
use std::path::Path;
use std::ptr::{null, null_mut};
use std::time::{SystemTime, UNIX_EPOCH};
use windows_sys::core::w;
use windows_sys::Win32::Foundation::{
    GetLastError, CRYPT_E_NOT_FOUND, ERROR_CANCELLED, ERROR_NO_MORE_FILES, HWND, NTE_USER_CANCELLED, SCARD_E_CANCELLED,
    SCARD_W_CANCELLED_BY_USER,
};
use windows_sys::Win32::Security::Cryptography::*;
use windows_sys::Win32::UI::WindowsAndMessaging::{MessageBoxW, IDYES, MB_DEFBUTTON2, MB_ICONQUESTION, MB_YESNO};

#[derive(serde::Serialize)]
pub struct Keuze {
    vingerafdruk: String,
    #[serde(flatten)]
    info: CertificaatInfo,
}

fn fout(code: i32) -> OndertekenFout {
    match code {
        NTE_USER_CANCELLED | SCARD_E_CANCELLED | SCARD_W_CANCELLED_BY_USER => OndertekenFout::Afgebroken,
        _ if code as u32 == ERROR_CANCELLED || code as u32 == 0x800704c7 => OndertekenFout::Afgebroken,
        _ => OndertekenFout::Sleutelprovider {
            detail: format!("{} (0x{code:08X})", std::io::Error::from_raw_os_error(code)),
        },
    }
}

fn laatste_fout() -> OndertekenFout {
    fout(unsafe { GetLastError() } as i32)
}

fn keuze(der: &[u8], nu: u64) -> Option<Keuze> {
    let info = certificaat_info(der).ok()?;
    if !info.ondersteund
        || info.sleutelgebruik_ondertekenen == Some(false)
        || !(info.geldig_van_unix..=info.geldig_tot_unix).contains(&nu)
    {
        return None;
    }
    let blad = open_pdf_signatures::cms_lees::lees_certificaat(der)?;
    use open_pdf_signatures::vertrouwen::{blad_gebruik_klopt, Rol};
    if !blad_gebruik_klopt(&blad, Rol::Ondertekenaar) {
        return None;
    }
    Some(Keuze {
        vingerafdruk: format!("{:X}", Sha256::digest(der)),
        info,
    })
}

struct Archief(HCERTSTORE);

impl Drop for Archief {
    fn drop(&mut self) {
        unsafe {
            CertCloseStore(self.0, 0);
        }
    }
}

struct Certificaat(*mut CERT_CONTEXT);

impl Drop for Certificaat {
    fn drop(&mut self) {
        unsafe {
            CertFreeCertificateContext(self.0);
        }
    }
}

// SAFETY: de context moet geldig blijven zolang de bytes in gebruik zijn.
unsafe fn bytes(context: &CERT_CONTEXT) -> &[u8] {
    std::slice::from_raw_parts(context.pbCertEncoded, context.cbCertEncoded as usize)
}

/// CertEnumCertificatesInStore neemt de vorige context over, ook bij fouten.
/// Bij een vroege terugkeer blijft die in ons bezit tot na het ondertekenen.
fn bezoek(mut verwerk: impl FnMut(&Certificaat, Keuze) -> bool) -> Result<(), OndertekenFout> {
    let nu = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    unsafe {
        let store = CertOpenStore(
            CERT_STORE_PROV_SYSTEM_W,
            0,
            0,
            CERT_SYSTEM_STORE_CURRENT_USER | CERT_STORE_OPEN_EXISTING_FLAG | CERT_STORE_READONLY_FLAG,
            w!("MY").cast(),
        );
        if store.is_null() {
            return Err(laatste_fout());
        }
        let archief = Archief(store);
        let mut vorig = null();
        loop {
            let ptr = CertEnumCertificatesInStore(archief.0, vorig);
            if ptr.is_null() {
                let code = GetLastError();
                return if code as i32 == CRYPT_E_NOT_FOUND || code == ERROR_NO_MORE_FILES {
                    Ok(())
                } else {
                    Err(fout(code as i32))
                };
            }
            let cert = Certificaat(ptr);
            let mut lengte = 0;
            // Vraag alleen naar de aanwezigheid van de providerkoppeling.
            if CertGetCertificateContextProperty(ptr, CERT_KEY_PROV_INFO_PROP_ID, null_mut(), &mut lengte) != 0 {
                if let Some(k) = keuze(bytes(&*ptr), nu) {
                    if !verwerk(&cert, k) {
                        return Ok(());
                    }
                }
            }
            vorig = ptr;
            std::mem::forget(cert);
        }
    }
}

pub fn certificaten() -> Result<Vec<Keuze>, OndertekenFout> {
    let mut lijst = Vec::new();
    bezoek(|_, k| {
        lijst.push(k);
        true
    })?;
    Ok(lijst)
}

/// Voeg lokaal beschikbare tussencertificaten toe. Geen netwerkverkeer,
/// geen nieuwe vertrouwensbeslissing en geen zelfondertekende wortel.
fn tussenliggende_certificaten(cert: &Certificaat) -> Vec<Vec<u8>> {
    unsafe {
        let mut para: CERT_CHAIN_PARA = std::mem::zeroed();
        para.cbSize = std::mem::size_of_val(&para) as u32;
        let mut context = null_mut();
        if CertGetCertificateChain(
            0,
            cert.0,
            null(),
            null_mut(),
            &para,
            CERT_CHAIN_CACHE_ONLY_URL_RETRIEVAL | CERT_CHAIN_DISABLE_AUTH_ROOT_AUTO_UPDATE | CERT_CHAIN_DISABLE_AIA,
            null(),
            &mut context,
        ) == 0
        {
            return Vec::new();
        }
        let mut keten = Vec::new();
        if (*context).cChain > 0 {
            let pad = &**(*context).rgpChain;
            for i in 1..pad.cElement as usize {
                let element = &**pad.rgpElement.add(i);
                if element.TrustStatus.dwInfoStatus & CERT_TRUST_IS_SELF_SIGNED == 0 {
                    keten.push(bytes(&*element.pCertContext).to_vec());
                }
            }
        }
        CertFreeCertificateChain(context);
        keten
    }
}

/// De webview kiest alleen de taal, nooit de vraag in het systeemvenster.
fn bevestiging(taal: &str) -> &'static str {
    match taal {
        "ar" => "هل تريد توقيع ملف PDF هذا رقميًا؟",
        "bg" => "Да се подпише ли цифрово този PDF?",
        "bn" => "এই PDF-এ ডিজিটাল স্বাক্ষর করবেন?",
        "ca" => "Voleu signar digitalment aquest PDF?",
        "cs" => "Digitálně podepsat tento PDF soubor?",
        "da" => "Underskriv denne PDF digitalt?",
        "de" => "Diese PDF-Datei digital signieren?",
        "el" => "Να υπογραφεί ψηφιακά αυτό το PDF;",
        "es" => "¿Firmar digitalmente este PDF?",
        "fa" => "این فایل PDF به‌صورت دیجیتال امضا شود؟",
        "fi" => "Allekirjoitetaanko tämä PDF digitaalisesti?",
        "fr" => "Signer numériquement ce PDF ?",
        "he" => "לחתום דיגיטלית על קובץ PDF זה?",
        "hi" => "इस PDF पर डिजिटल हस्ताक्षर करें?",
        "hr" => "Digitalno potpisati ovaj PDF?",
        "hu" => "Digitálisan aláírja ezt a PDF-et?",
        "id" => "Tanda tangani PDF ini secara digital?",
        "it" => "Firmare digitalmente questo PDF?",
        "ja" => "この PDF にデジタル署名しますか？",
        "ko" => "이 PDF에 디지털 서명하시겠습니까?",
        "lo" => "ລົງລາຍເຊັນດິຈິຕອນໃນ PDF ນີ້ບໍ?",
        "ms" => "Tandatangani PDF ini secara digital?",
        "nb" => "Signer denne PDF-filen digitalt?",
        "nl" => "Deze PDF digitaal ondertekenen?",
        "pl" => "Podpisać cyfrowo ten plik PDF?",
        "pt" => "Assinar digitalmente este PDF?",
        "ro" => "Semnați digital acest PDF?",
        "ru" => "Подписать этот PDF цифровой подписью?",
        "sk" => "Digitálne podpísať tento súbor PDF?",
        "sr" => "Дигитално потписати овај PDF?",
        "sv" => "Signera den här PDF-filen digitalt?",
        "sw" => "Ungependa kutia saini PDF hii kidijitali?",
        "ta" => "இந்த PDF இல் டிஜிட்டல் கையொப்பமிட வேண்டுமா?",
        "th" => "ลงลายมือชื่อดิจิทัลใน PDF นี้หรือไม่",
        "tr" => "Bu PDF dijital olarak imzalansın mı?",
        "uk" => "Підписати цей PDF цифровим підписом?",
        "ur" => "کیا اس PDF پر ڈیجیٹل دستخط کریں؟",
        "vi" => "Ký số tệp PDF này?",
        "zh" => "为此 PDF 添加数字签名吗？",
        _ => "Digitally sign this PDF?",
    }
}

pub fn onderteken(
    hwnd: HWND,
    bron: &Path,
    doel: &Path,
    vingerafdruk: &str,
    bron_hash: &[u8; 32],
    taal: &str,
    opties: &Ondertekenopties,
    tijdstempel: Option<Tijdstempelaar<'_>>,
) -> Result<(), OndertekenFout> {
    let mut tijdstempel = tijdstempel;
    let mut resultaat = Err(fout(CRYPT_E_NOT_FOUND));
    bezoek(|cert, k| {
        if k.vingerafdruk != vingerafdruk {
            return true;
        }
        let keten = tussenliggende_certificaten(cert);
        let keten: Vec<_> = keten.iter().map(Vec::as_slice).collect();
        let teken = |hash: &[u8; 32]| {
            // Ook een sleutel met gecachte toestemming mag nooit stil tekenen.
            let tekst = format!(
                "{}\n\n{}\n→ {}\n\n{}\nSHA-256: {}",
                bevestiging(taal),
                bron.display(),
                doel.display(),
                k.info.naam,
                k.vingerafdruk
            );
            let tekst: Vec<_> = tekst.encode_utf16().chain([0]).collect();
            let antwoord = unsafe {
                MessageBoxW(
                    hwnd,
                    tekst.as_ptr(),
                    w!("Open PDF Studio"),
                    MB_YESNO | MB_DEFBUTTON2 | MB_ICONQUESTION,
                )
            };
            if antwoord != IDYES {
                return Err(OndertekenFout::Afgebroken);
            }
            let sleutel = Sleutel::open(cert, hwnd)?;
            sleutel.teken(hash, k.info.rsa_bits.unwrap().div_ceil(8))
        };
        resultaat = onderteken_bestand_extern(
            bron,
            bron_hash,
            doel,
            unsafe { bytes(&*cert.0) },
            &keten,
            &teken,
            opties,
            tijdstempel.take(),
        );
        false
    })?;
    resultaat
}

struct Sleutel {
    handle: usize,
    soort: CERT_KEY_SPEC,
    vrijgeven: i32,
}

impl Drop for Sleutel {
    fn drop(&mut self) {
        if self.vrijgeven != 0 {
            unsafe {
                if self.soort == CERT_NCRYPT_KEY_SPEC {
                    NCryptFreeObject(self.handle);
                } else {
                    CryptReleaseContext(self.handle, 0);
                }
            }
        }
    }
}

impl Sleutel {
    fn open(cert: &Certificaat, hwnd: HWND) -> Result<Self, OndertekenFout> {
        let mut s = Self {
            handle: 0,
            soort: 0,
            vrijgeven: 0,
        };
        // Eerst CNG, dan pas CryptoAPI. Met ALLOW_NCRYPT is de volgorde andersom
        // en kan een oude CSP zonder SHA-256 winnen van een moderne KSP. Een
        // token met alleen een CSP blijft werken via `teken`.
        let flags = CRYPT_ACQUIRE_PREFER_NCRYPT_KEY_FLAG
            | CRYPT_ACQUIRE_COMPARE_KEY_FLAG
            | CRYPT_ACQUIRE_NO_HEALING
            | CRYPT_ACQUIRE_WINDOW_HANDLE_FLAG;
        let ok = unsafe {
            CryptAcquireCertificatePrivateKey(
                cert.0,
                flags,
                std::ptr::addr_of!(hwnd).cast(),
                &mut s.handle,
                &mut s.soort,
                &mut s.vrijgeven,
            )
        };
        if ok == 0 {
            return Err(laatste_fout());
        }
        Ok(s)
    }

    /// Eén aanroep met de bekende RSA-moduluslengte, ook bij annuleren
    /// of een verkeerde pincode geen tweede poging.
    fn teken(&self, hash: &[u8; 32], lengte: usize) -> Result<Vec<u8>, OndertekenFout> {
        let mut uit = vec![0; lengte];
        let mut n = lengte as u32;
        if self.soort == CERT_NCRYPT_KEY_SPEC {
            let padding = BCRYPT_PKCS1_PADDING_INFO {
                pszAlgId: BCRYPT_SHA256_ALGORITHM,
            };
            let status = unsafe {
                NCryptSignHash(
                    self.handle,
                    std::ptr::addr_of!(padding).cast(),
                    hash.as_ptr(),
                    32,
                    uit.as_mut_ptr(),
                    n,
                    &mut n,
                    NCRYPT_PAD_PKCS1_FLAG,
                )
            };
            if status != 0 {
                return Err(fout(status));
            }
        } else {
            let mut h = 0;
            unsafe {
                if CryptCreateHash(self.handle, CALG_SHA_256, 0, 0, &mut h) == 0 {
                    return Err(laatste_fout());
                }
                let ok = CryptSetHashParam(h, HP_HASHVAL, hash.as_ptr(), 0) != 0
                    && CryptSignHashW(h, self.soort, null(), 0, uit.as_mut_ptr(), &mut n) != 0;
                let fout = (!ok).then(laatste_fout);
                CryptDestroyHash(h);
                if let Some(e) = fout {
                    return Err(e);
                }
            }
            // CryptoAPI levert RSA in little-endian, CMS verwacht big-endian.
            uit.reverse();
        }
        if n as usize != lengte {
            return Err(OndertekenFout::Sleutelprovider {
                detail: format!("RSA: {n}/{lengte}"),
            });
        }
        Ok(uit)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn selectie_en_annulering() {
        const BLAD: &[u8] = include_bytes!("../../../../open-pdf-signatures/tests/fixtures/verifieer/blad.der");
        for der in [
            include_bytes!("../../../../open-pdf-signatures/tests/fixtures/verifieer/k-blad-serverauth.der").as_slice(),
            include_bytes!("../../../../open-pdf-signatures/tests/fixtures/verifieer/tsa.der").as_slice(),
        ] {
            let info = certificaat_info(der).unwrap();
            assert!(keuze(der, info.geldig_van_unix).is_none());
        }
        let info = certificaat_info(BLAD).unwrap();
        let k = keuze(BLAD, info.geldig_van_unix).unwrap();
        assert_eq!(k.vingerafdruk.len(), 64);
        assert!(keuze(BLAD, info.geldig_tot_unix + 1).is_none());
        assert!(keuze(BLAD, info.geldig_van_unix - 1).is_none());
        for code in [
            NTE_USER_CANCELLED,
            SCARD_E_CANCELLED,
            SCARD_W_CANCELLED_BY_USER,
            ERROR_CANCELLED as i32,
        ] {
            assert_eq!(fout(code), OndertekenFout::Afgebroken);
        }
        assert!(matches!(fout(5), OndertekenFout::Sleutelprovider { .. }));
    }

    // Alleen tijdelijke sleutels van de ingebouwde softwareproviders.
    // Deze tests openen geen certificaatarchief, token of dialoog.
    #[test]
    fn cryptoapi_rsa_sha256() {
        unsafe {
            let mut provider = 0;
            assert_ne!(
                CryptAcquireContextW(
                    &mut provider,
                    null(),
                    MS_ENH_RSA_AES_PROV_W,
                    PROV_RSA_AES,
                    CRYPT_VERIFYCONTEXT | CRYPT_SILENT
                ),
                0
            );
            let sleutel = Sleutel {
                handle: provider,
                soort: AT_SIGNATURE,
                vrijgeven: 1,
            };
            let mut key = 0;
            assert_ne!(CryptGenKey(provider, AT_SIGNATURE, 2048 << 16, &mut key), 0);
            let mut sig = sleutel.teken(&Sha256::digest(b"test").into(), 256).unwrap();
            sig.reverse();
            let mut h = 0;
            assert_ne!(CryptCreateHash(provider, CALG_SHA_256, 0, 0, &mut h), 0);
            assert_ne!(CryptHashData(h, b"test".as_ptr(), 4, 0), 0);
            let ok = CryptVerifySignatureW(h, sig.as_ptr(), sig.len() as u32, key, null(), 0);
            CryptDestroyHash(h);
            CryptDestroyKey(key);
            assert_ne!(ok, 0);
        }
    }

    #[test]
    fn cng_rsa_sha256() {
        unsafe {
            let mut provider = 0;
            assert_eq!(NCryptOpenStorageProvider(&mut provider, MS_KEY_STORAGE_PROVIDER, 0), 0);
            let mut key = 0;
            // Een null-naam geeft een tijdelijke sleutel.
            let status = NCryptCreatePersistedKey(provider, &mut key, NCRYPT_RSA_ALGORITHM, null(), 0, 0);
            NCryptFreeObject(provider);
            assert_eq!(status, 0);
            let sleutel = Sleutel {
                handle: key,
                soort: CERT_NCRYPT_KEY_SPEC,
                vrijgeven: 1,
            };
            let bits = 2048u32.to_le_bytes();
            assert_eq!(NCryptSetProperty(key, NCRYPT_LENGTH_PROPERTY, bits.as_ptr(), 4, 0), 0);
            assert_eq!(NCryptFinalizeKey(key, NCRYPT_SILENT_FLAG), 0);
            let hash = [42; 32];
            let sig = sleutel.teken(&hash, 256).unwrap();
            let padding = BCRYPT_PKCS1_PADDING_INFO {
                pszAlgId: BCRYPT_SHA256_ALGORITHM,
            };
            assert_eq!(
                NCryptVerifySignature(
                    key,
                    std::ptr::addr_of!(padding).cast(),
                    hash.as_ptr(),
                    32,
                    sig.as_ptr(),
                    sig.len() as u32,
                    NCRYPT_PAD_PKCS1_FLAG
                ),
                0
            );
        }
    }
}
