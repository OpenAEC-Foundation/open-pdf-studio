//! A click-through miniature window. No WebView, file access or modal drag loop.
use std::cell::Cell;
use std::ptr::{null, null_mut};
use windows_sys::core::w;
use windows_sys::Win32::Foundation::{HWND, POINT};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DestroyWindow, GetCursorPos, KillTimer, SetLayeredWindowAttributes, SetTimer,
    SetWindowPos, HWND_TOPMOST, LWA_ALPHA, SWP_NOACTIVATE, SWP_NOSIZE, SWP_SHOWWINDOW, WS_CAPTION,
    WS_DISABLED, WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT, WS_POPUP,
};

thread_local! {
    static PREVIEW: Cell<HWND> = const { Cell::new(null_mut()) };
}

// The UI thread owns both the popup and its timer. Ignore queued ticks
// after cancellation, and clean up even if the WebView misses mouseup.
unsafe extern "system" fn follow(hwnd: HWND, _: u32, _: usize, _: u32) {
    if PREVIEW.get() != hwnd {
        return;
    }
    let mut pt = POINT { x: 0, y: 0 };
    if !super::primary_pointer_down() || GetCursorPos(&mut pt) == 0 {
        hide();
        return;
    }
    SetWindowPos(
        hwnd,
        HWND_TOPMOST,
        pt.x + 12,
        pt.y + 12,
        0,
        0,
        SWP_NOACTIVATE | SWP_NOSIZE | SWP_SHOWWINDOW,
    );
}

fn hide() {
    let hwnd = PREVIEW.replace(null_mut());
    if !hwnd.is_null() {
        unsafe {
            KillTimer(hwnd, 1);
            DestroyWindow(hwnd);
        }
    }
}

pub(super) fn set_visible(visible: bool) {
    hide();
    if !visible || !super::primary_pointer_down() {
        return;
    }
    const SS_WHITERECT: u32 = 6;
    unsafe {
        let hwnd = CreateWindowExW(
            WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
            w!("STATIC"),
            w!("Open PDF Studio"),
            WS_POPUP | WS_CAPTION | WS_DISABLED | SS_WHITERECT,
            0,
            0,
            240,
            150,
            null_mut(),
            null_mut(),
            null_mut(),
            null(),
        );
        if hwnd.is_null() {
            return;
        }
        PREVIEW.set(hwnd);
        if SetLayeredWindowAttributes(hwnd, 0, 175, LWA_ALPHA) == 0
            || SetTimer(hwnd, 1, 16, Some(follow)) == 0
        {
            hide();
            return;
        }
        follow(hwnd, 0, 0, 0);
    }
}
