use std::fs;
use std::path::Path;

fn resolve_version() -> String {
    let version_file = Path::new("../VERSION");
    println!("cargo:rerun-if-changed={}", version_file.display());
    if let Ok(raw) = fs::read_to_string(version_file) {
        let v = raw.trim().trim_start_matches('v');
        if !v.is_empty() {
            return v.to_string();
        }
    }

    let changelog = Path::new("../debian/changelog");
    println!("cargo:rerun-if-changed={}", changelog.display());
    if let Ok(raw) = fs::read_to_string(changelog) {
        if let Some(first) = raw.lines().next() {
            if let (Some(l), Some(r)) = (first.find('('), first.find(')')) {
                if r > l + 1 {
                    let v = first[l + 1..r].trim();
                    if !v.is_empty() {
                        return v.to_string();
                    }
                }
            }
        }
    }

    std::env::var("CARGO_PKG_VERSION").unwrap_or_else(|_| "0.0.0".to_string())
}

fn git_dirty() -> bool {
    let root = Path::new("..");
    if !root.join(".git").exists() {
        return false;
    }
    println!("cargo:rerun-if-changed=../.git/HEAD");
    println!("cargo:rerun-if-changed=../.git/index");
    let unstaged = std::process::Command::new("git")
        .args(["-C", "..", "diff", "--quiet"])
        .status();
    let staged = std::process::Command::new("git")
        .args(["-C", "..", "diff", "--cached", "--quiet"])
        .status();
    matches!(unstaged, Ok(status) if !status.success())
        || matches!(staged, Ok(status) if !status.success())
}

fn main() {
    embed_webview2();
    // Tauri 2.6 derives the target directory from OUT_DIR. Newer Cargo versions
    // use build/<package>/<hash>/out, so that derived directory is different.
    // Provide the directory Tauri scans; Windows packaging copies the loader itself.
    let mut temporary_build_dir = None;
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows")
        && std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("gnu")
    {
        if let Some(out) = std::env::var_os("OUT_DIR") {
            let out = std::path::PathBuf::from(out);
            if let Some(derived) = out.ancestors().nth(3) {
                let dir = derived.join("build");
                if !dir.exists() {
                    fs::create_dir_all(&dir).expect("create Tauri build directory");
                    temporary_build_dir = Some(dir);
                }
            }
        }
    }
    let mut version = resolve_version();
    if git_dirty() {
        version.push_str("-dirty");
    }
    println!("cargo:rustc-env=TMDCHECK_VERSION={version}");
    tauri_build::build();
    if let Some(dir) = temporary_build_dir {
        let _ = fs::remove_dir(dir);
    }
}

// MinGW uses the dynamic WebView2 loader. Embed it so that the desktop
// executable also starts when downloaded without a separate DLL.
fn embed_webview2() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows")
        || std::env::var("CARGO_CFG_TARGET_ENV").as_deref() != Ok("gnu")
        || std::env::var("CARGO_CFG_TARGET_ARCH").as_deref() != Ok("x86_64")
    {
        return;
    }
    let cargo = std::env::var_os("CARGO").unwrap_or_else(|| "cargo".into());
    let manifest = Path::new(&std::env::var_os("CARGO_MANIFEST_DIR").unwrap()).join("Cargo.toml");
    let output = std::process::Command::new(cargo)
        .args([
            "metadata",
            "--offline",
            "--locked",
            "--format-version",
            "1",
            "--filter-platform",
            "x86_64-pc-windows-gnu",
            "--manifest-path",
        ])
        .arg(manifest)
        .output()
        .expect("run cargo metadata to locate WebView2Loader.dll");
    assert!(
        output.status.success(),
        "cargo metadata failed: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    let metadata: serde_json::Value =
        serde_json::from_slice(&output.stdout).expect("parse cargo metadata");
    let dll = metadata["packages"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|p| p["name"] == "webview2-com-sys")
        .filter_map(|p| p["manifest_path"].as_str())
        .map(|p| {
            Path::new(p)
                .parent()
                .unwrap()
                .join("x64/WebView2Loader.dll")
        })
        .find(|p| p.is_file())
        .expect("locate WebView2Loader.dll");
    let out = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap());
    fs::copy(&dll, out.join("WebView2Loader.dll")).expect("copy WebView2Loader.dll");
    println!("cargo:rerun-if-changed={}", dll.display());
    for name in [
        "CompareBrowserVersions",
        "CreateCoreWebView2Environment",
        "CreateCoreWebView2EnvironmentWithOptions",
        "GetAvailableCoreWebView2BrowserVersionString",
        "GetAvailableCoreWebView2BrowserVersionStringWithOptions",
    ] {
        println!("cargo:rustc-link-arg=-Wl,--wrap,{name}");
        println!("cargo:rustc-link-arg=-Wl,--wrap,__imp_{name}");
        println!("cargo:rustc-link-arg=-Wl,-u,__wrap_{name}");
        println!("cargo:rustc-link-arg=-Wl,-u,__wrap___imp_{name}");
    }
}
