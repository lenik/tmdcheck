# Windows (win32) packaging

The portable Windows package contains `tmdcheck.exe`, `tmd.exe`, and the demo
documents. On Linux, install the Rust target and MinGW-w64 compiler:

```bash
rustup target add x86_64-pc-windows-gnu
make -C packaging/win32/mingw local
# or build without uploading:
zfr package --only mingw -U
```

The default `zfr package` run also builds this Windows package when the
cross-compiler is available. On native Windows, run the same Make target from
MSYS2 or Git Bash; the installed native Rust toolchain is used.
Set `TMDCHECK_RUST_TARGET` to select a specific Windows Rust target.

The package includes the desktop executable `<pkg>_mingw-<ver>.exe`, the CLI
`tmd_mingw-<ver>.exe`, and the complete `<pkg>_mingw-<ver>-portable.zip`.
The 64-bit MinGW desktop executable embeds the WebView2 loader and can run
without a separate DLL. The desktop application requires Microsoft Edge WebView2 Runtime.

| Target | Directory | Host shell | Artifact |
|--------|-----------|------------|----------|
| mingw-w64 portable | `mingw/` | bash / MSYS | `<pkg>_mingw-<ver>.exe` |
| Inno Setup installer | `innosetup/` | **cmd.exe / PowerShell** | `<pkg>-<ver>.exe` |
| WiX MSI | `wix/` | **cmd.exe / PowerShell** | `<pkg>-<ver>.msi` |

```bat
cd packaging\win32\innosetup
build.cmd
```

```powershell
cd packaging\win32\wix
.\build.ps1 -Name tmdcheck -Version 1.2.3
```

From a Unix checkout, `make -C packaging/win32` builds locally when tools
exist (mingw-w64 / wine / wixl). Remote Windows builds use **gh-makerelease**
with a `.build-host` file (not `host.sh`).

### Local / cross

- **mingw**: MinGW/MSYS, or `x86_64-w64-mingw32-gcc`
- **innosetup** (Windows): `build.cmd` → `build.ps1` → `ISCC.exe`
- **innosetup** (Unix cross): `wine` + `ISCC.exe` (`INNOSETUP_DIR`)
- **wix** (Windows): `build.cmd` → `build.ps1` → WiX 4 (`wix`) or WiX 3 (`candle`/`light`)
- **wix** (Unix): optional `wixl`; else remote via gh-makerelease

### `.build-host` (gh-makerelease)

```
<project>/.config/tmdcheck/<packaging>.build-host
$HOME/.config/tmdcheck/<packaging>.build-host
```

`<packaging>` is `mingw`, `innosetup`, or `wix`, then `win32`.

```
# jump
name: bastion
host: jump.example.com:22
user: ops
identity: ~/.ssh/id_ed25519

name: winbuild
host: 10.0.0.8
user: builder
shell: powershell
build_dir: C:/build/tmdcheck
```

`shell` for the **last** hop: `bash` (default), `cmd`, or `powershell`/`ps`.
Inno Setup and WiX default to `powershell` when `shell` is omitted.

Blank lines separate hosts (`ssh -J` hops). Only the last `build_dir` is used.
See `build-host.example`.
