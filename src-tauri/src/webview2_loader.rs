// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

//! Load the embedded WebView2 loader from the user's local application data.

use std::ffi::{c_void, CStr};
use std::fs;
use std::os::windows::ffi::OsStrExt;
use std::path::PathBuf;
use std::sync::OnceLock;

type Ptr = *mut c_void;
const E_FAIL: i32 = 0x8000_4005u32 as i32;
static DLL: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/WebView2Loader.dll"));
static LOADER: OnceLock<usize> = OnceLock::new();

#[link(name = "kernel32")]
extern "system" {
    fn LoadLibraryExW(name: *const u16, file: Ptr, flags: u32) -> Ptr;
    fn GetProcAddress(module: Ptr, name: *const i8) -> Ptr;
}

fn load() -> Option<Ptr> {
    use sha2::{Digest, Sha256};
    let base = std::env::var_os("LOCALAPPDATA")
        .filter(|p| !p.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    let hash = hex::encode(Sha256::digest(DLL));
    let dir = base.join("tmdcheck").join("webview2").join(&hash[..16]);
    fs::create_dir_all(&dir).ok()?;
    let path = dir.join("WebView2Loader.dll");
    if fs::read(&path).ok().as_deref() != Some(DLL) {
        let temp = dir.join(format!("WebView2Loader-{}.tmp", std::process::id()));
        fs::write(&temp, DLL).ok()?;
        if fs::rename(&temp, &path).is_err() {
            let _ = fs::remove_file(&temp);
            if fs::read(&path).ok().as_deref() != Some(DLL) {
                return None;
            }
        }
    }
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    // LOAD_WITH_ALTERED_SEARCH_PATH
    let module = unsafe { LoadLibraryExW(wide.as_ptr(), std::ptr::null_mut(), 0x8) };
    (!module.is_null()).then_some(module)
}

fn symbol(name: &CStr) -> Option<Ptr> {
    let module = *LOADER.get_or_init(|| load().map(|p| p as usize).unwrap_or(0));
    if module == 0 {
        return None;
    }
    let f = unsafe { GetProcAddress(module as Ptr, name.as_ptr()) };
    (!f.is_null()).then_some(f)
}

#[repr(transparent)]
pub struct ImportPointer(*const c_void);
unsafe impl Sync for ImportPointer {}

macro_rules! wrapper {
    ($wrap:ident, $imp:ident, $name:literal, ($($arg:ident),*)) => {
        #[allow(non_snake_case)]
        #[no_mangle]
        pub unsafe extern "system" fn $wrap($($arg: Ptr),*) -> i32 {
            match symbol(unsafe { CStr::from_bytes_with_nul_unchecked(concat!($name, "\0").as_bytes()) }) {
                Some(f) => {
                    let f: unsafe extern "system" fn($(wrapper!(@type $arg)),*) -> i32 =
                        unsafe { std::mem::transmute(f) };
                    unsafe { f($($arg),*) }
                }
                None => E_FAIL,
            }
        }

        #[allow(non_upper_case_globals)]
        #[no_mangle]
        pub static $imp: ImportPointer = ImportPointer($wrap as *const c_void);
    };
    (@type $arg:ident) => { Ptr };
}

wrapper!(
    __wrap_CompareBrowserVersions,
    __wrap___imp_CompareBrowserVersions,
    "CompareBrowserVersions",
    (a, b, c)
);
wrapper!(
    __wrap_CreateCoreWebView2Environment,
    __wrap___imp_CreateCoreWebView2Environment,
    "CreateCoreWebView2Environment",
    (a)
);
wrapper!(
    __wrap_CreateCoreWebView2EnvironmentWithOptions,
    __wrap___imp_CreateCoreWebView2EnvironmentWithOptions,
    "CreateCoreWebView2EnvironmentWithOptions",
    (a, b, c, d)
);
wrapper!(
    __wrap_GetAvailableCoreWebView2BrowserVersionString,
    __wrap___imp_GetAvailableCoreWebView2BrowserVersionString,
    "GetAvailableCoreWebView2BrowserVersionString",
    (a, b)
);
wrapper!(
    __wrap_GetAvailableCoreWebView2BrowserVersionStringWithOptions,
    __wrap___imp_GetAvailableCoreWebView2BrowserVersionStringWithOptions,
    "GetAvailableCoreWebView2BrowserVersionStringWithOptions",
    (a, b, c)
);

pub fn retain() {
    std::hint::black_box((
        &__wrap___imp_CompareBrowserVersions,
        &__wrap___imp_CreateCoreWebView2Environment,
        &__wrap___imp_CreateCoreWebView2EnvironmentWithOptions,
        &__wrap___imp_GetAvailableCoreWebView2BrowserVersionString,
        &__wrap___imp_GetAvailableCoreWebView2BrowserVersionStringWithOptions,
    ));
}
