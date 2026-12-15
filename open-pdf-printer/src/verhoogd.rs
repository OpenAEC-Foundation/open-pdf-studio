//! Een programma met beheerdersrechten starten en op de afloop wachten.
//! Windows vraagt de gebruiker daarbij om toestemming.

use std::mem::{size_of, zeroed};
use std::path::Path;

use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, ERROR_CANCELLED};
use windows_sys::Win32::System::Threading::{GetExitCodeProcess, WaitForSingleObject};
use windows_sys::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW};

fn breed(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

/// Start `programma` met `argumenten` (al geciteerd, zie `crate::citeer`) met
/// beheerdersrechten, zonder venster, en wacht tot het klaar is. Geeft de
/// afsluitcode van het programma.
pub fn draai(programma: &Path, argumenten: &str) -> Result<u32, String> {
    let werkwoord = breed("runas");
    let bestand = breed(&programma.to_string_lossy());
    let parameters = breed(argumenten);
    let mut info: SHELLEXECUTEINFOW = unsafe { zeroed() };
    info.cbSize = size_of::<SHELLEXECUTEINFOW>() as u32;
    info.fMask = SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC;
    info.lpVerb = werkwoord.as_ptr();
    info.lpFile = bestand.as_ptr();
    info.lpParameters = parameters.as_ptr();
    info.nShow = 0; // SW_HIDE
    if unsafe { ShellExecuteExW(&mut info) } == 0 {
        let fout = unsafe { GetLastError() };
        return Err(if fout == ERROR_CANCELLED {
            "The request for administrator rights was declined.".to_string()
        } else {
            format!("Starting with administrator rights failed (Windows error {fout}).")
        });
    }
    if info.hProcess.is_null() {
        return Err("Starting with administrator rights gave no process to wait for.".to_string());
    }
    let mut code = 1u32;
    unsafe {
        WaitForSingleObject(info.hProcess, u32::MAX);
        let gelezen = GetExitCodeProcess(info.hProcess, &mut code);
        CloseHandle(info.hProcess);
        if gelezen == 0 {
            return Err("The result of the elevated program could not be read.".to_string());
        }
    }
    Ok(code)
}
