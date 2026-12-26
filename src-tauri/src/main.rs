// Prevents an extra console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(all(windows, target_env = "gnu", target_arch = "x86_64"))]
mod webview2_loader;

fn main() {
    #[cfg(all(windows, target_env = "gnu", target_arch = "x86_64"))]
    webview2_loader::retain();
    #[cfg(windows)]
    {
        if std::env::var_os("HOME").filter(|h| !h.is_empty()).is_none() {
            if let Some(home) = std::env::var_os("USERPROFILE") {
                std::env::set_var("HOME", home);
            }
        }
        // Release builds use the Windows GUI subsystem. Attach to the parent
        // console so --help, --version, and headless commands can print output.
        if std::env::args_os().len() > 1 {
            use std::ffi::c_void;
            #[link(name = "kernel32")]
            extern "system" {
                fn AttachConsole(pid: u32) -> i32;
                fn GetStdHandle(which: u32) -> *mut c_void;
                fn SetStdHandle(which: u32, handle: *mut c_void) -> i32;
                fn CreateFileW(
                    name: *const u16,
                    access: u32,
                    share: u32,
                    security: *mut c_void,
                    disposition: u32,
                    flags: u32,
                    template: *mut c_void,
                ) -> *mut c_void;
            }
            unsafe {
                let stdout = (-11i32) as u32;
                let stderr = (-12i32) as u32;
                let missing = |h: *mut c_void| h.is_null() || h as isize == -1;
                let out_missing = missing(GetStdHandle(stdout));
                let err_missing = missing(GetStdHandle(stderr));
                if (out_missing || err_missing) && AttachConsole(u32::MAX) != 0 {
                    let name: Vec<u16> = "CONOUT$\0".encode_utf16().collect();
                    let h = CreateFileW(
                        name.as_ptr(),
                        0x4000_0000,
                        3,
                        std::ptr::null_mut(),
                        3,
                        0,
                        std::ptr::null_mut(),
                    );
                    if !missing(h) {
                        if out_missing {
                            SetStdHandle(stdout, h);
                        }
                        if err_missing {
                            SetStdHandle(stderr, h);
                        }
                    }
                }
            }
        }
    }
    #[cfg(target_os = "linux")]
    if std::env::var_os("WEBKIT_DISABLE_COMPOSITING_MODE").is_none() {
        std::env::set_var("WEBKIT_DISABLE_COMPOSITING_MODE", "1");
    }
    tmdcheck_lib::run()
}
