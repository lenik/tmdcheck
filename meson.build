project(
    'tmdcheck',
    'c',
    version: run_command(
        'sh',
        '-c', '''
        v=$(
            command -v zfr >/dev/null 2>&1 && zfr version 2>/dev/null || true
        )
        if [ -z "$v" ] && [ -f VERSION ]; then
            v=$(head -n1 VERSION | tr -d '\r')
            v=${v#v}
        fi
        if [ -z "$v" ]; then
            v="0.0.0" # FIXED TO 0.0.0, DO NOT MODIFY
        fi
        printf '%s' "$v"
        ''',
        check: false,
    ).stdout().strip(),
    license: 'AGPL-3.0-or-later',
)

project_author = 'Lenik'
project_email = 'tmdcheck@bodz.net'
project_year = 2026

fs = import('fs')
asciidoctor = find_program('asciidoctor', required: true)
cargo = find_program('cargo', required: true)
pnpm_dirs = []
_user_pnpm_bin = run_command(
    'sh',
    '-c', '''
        home="${HOME:-}"
        if [ ! -d "$home/.local/share/pnpm/bin" ]; then
            login=$(id -un)
            if [ "$login" = root ]; then
                login=${SUDO_USER:-${LOGNAME:-${USER:-$login}}}
            fi
            home=$(getent passwd "$login" 2>/dev/null | cut -d: -f6 || true)
        fi
        pnpm_bin="$home/.local/share/pnpm/bin"
        if command -v cygpath >/dev/null 2>&1; then
            if [ -d "$pnpm_bin" ]; then
                cygpath -m "$pnpm_bin"
            fi
        else
            printf %s "$pnpm_bin"
        fi
    ''',
    check: false,
).stdout().strip()
if _user_pnpm_bin != ''
    pnpm_dirs += [_user_pnpm_bin]
endif
pnpm = find_program('pnpm', dirs: pnpm_dirs, required: false)
bash = find_program('bash', required: true)

prefix = get_option('prefix')
bindir = prefix / get_option('bindir')
datadir = prefix / get_option('datadir')
localedir = prefix / get_option('localedir')
mandir = prefix / get_option('mandir')
pkgdocdir = datadir / 'doc' / meson.project_name()

subdir('po')

build_gui = find_program('scripts/build-gui.sh', dirs: meson.project_source_root(), required: true)
# The installed GUI is an ELF program. Packaging lint treats executable() as
# the marker for an architecture-specific RPM.

tmdcheck_exe = custom_target(
    'tmdcheck',
    output: host_machine.system() == 'windows' ? 'tmdcheck.exe' : 'tmdcheck',
    command: [
        bash,
        build_gui,
        meson.project_build_root(),
        meson.project_source_root(),
        '@OUTPUT@',
        get_option('buildtype'),
        host_machine.system(),
        host_machine.cpu_family(),
    ],
    build_by_default: true,
    build_always_stale: true,
    install: true,
    install_dir: bindir,
    console: true,
)

tmd_cli_exe = custom_target(
    'tmd-cli',
    output: host_machine.system() == 'windows' ? 'tmd.exe' : 'tmd',
    command: [
        bash,
        files('scripts/build-cli.sh'),
        meson.project_build_root(),
        meson.project_source_root(),
        '@OUTPUT@',
        get_option('buildtype'),
        host_machine.system(),
        host_machine.cpu_family(),
    ],
    build_by_default: true,
    build_always_stale: true,
    install: true,
    install_dir: bindir,
    console: true,
)

install_data(
    'tmdcheck.bash',
    install_dir: datadir / 'bash-completion' / 'completions',
    rename: 'tmdcheck',
)

install_data(
    'tmd.bash',
    install_dir: datadir / 'bash-completion' / 'completions',
    rename: 'tmd',
)

if host_machine.system() == 'linux'
    subdir('panel')
endif

install_data(
    'data/applications/tmdcheck.desktop',
    install_dir: datadir / 'applications',
)

install_data(
    'data/mime/tmdcheck.xml',
    install_dir: datadir / 'mime' / 'packages',
)

install_data(
    'data/metainfo/net.bodz.tmdcheck.metainfo.xml',
    install_dir: datadir / 'metainfo',
)

foreach size : ['16x16', '24x24', '32x32', '48x48', '64x64', '128x128', '256x256']
    install_data(
        'data/icons/hicolor' / size / 'apps' / 'tmdcheck.png',
        install_dir: datadir / 'icons' / 'hicolor' / size / 'apps',
    )
endforeach

install_data(
    'data/icons/hicolor/scalable/apps/tmdcheck.svg',
    install_dir: datadir / 'icons' / 'hicolor' / 'scalable' / 'apps',
)

install_data(
    'data/icons/hicolor/128x128/apps/tmdcheck.png',
    install_dir: datadir / 'pixmaps',
)

install_data(
    [
        'LICENSE',
        'README.md',
        'README-zh_CN.md',
        'HISTORY.tmd',
        'HISTORY-zh_CN.tmd',
        'HISTORY.css',
        'config.example.json',
    ],
    install_dir: pkgdocdir,
)

install_data(
    ['crates/tmd-cli/README.md', 'crates/tmd-cli/README-zh_CN.md'],
    install_dir: pkgdocdir / 'crates' / 'tmd-cli',
)

install_data(
    'debian/changelog-zh_CN',
    install_dir: pkgdocdir,
    rename: 'changelog-zh_CN',
)

install_subdir(
    'data/gravatar',
    install_dir: datadir / 'tmdcheck',
)

install_subdir(
    'demo',
    install_dir: pkgdocdir,
)

install_subdir(
    'docs/screenshots',
    install_dir: pkgdocdir / 'docs',
)

install_data(
    'debian/changelog',
    install_dir: pkgdocdir,
    rename: 'changelog',
)

custom_target(
    'tmdcheck-man',
    input: 'man/tmdcheck.adoc',
    output: 'tmdcheck.1',
    command: [
        asciidoctor,
        '-b', 'manpage',
        '-a', 'project-version=' + meson.project_version(),
        '-a', 'project-year=@0@'.format(project_year),
        '-a', 'project-author=' + project_author,
        '-a', 'project-email=' + project_email,
        '-o', '@OUTPUT@',
        '@INPUT@',
    ],
    build_by_default: true,
    install: true,
    install_dir: mandir / 'man1',
)

foreach loc : ['ar', 'de', 'es', 'fr', 'it', 'ja', 'ko', 'zh_CN']
    custom_target(
        'tmdcheck-man-' + loc,
        input: 'man' / loc / 'tmdcheck.adoc',
        output: 'tmdcheck-' + loc + '.1',
        command: [
            asciidoctor,
            '-b', 'manpage',
            '-a', 'project-version=' + meson.project_version(),
            '-a', 'project-year=@0@'.format(project_year),
            '-a', 'project-author=' + project_author,
            '-a', 'project-email=' + project_email,
            '-o', '@OUTPUT@',
            '@INPUT@',
        ],
        build_by_default: true,
        install: true,
        install_dir: mandir / loc / 'man1',
        install_tag: 'man',
    )
endforeach

test(
    'rust-unit',
    bash,
    args: [
        '-euc', '''
            SOURCE_ROOT="@2@"
            BUILD_ROOT="@1@"
            . "@2@/scripts/tauri-build-env.sh"
            tmdcheck_prepare_build_env
            cargo test --offline --locked --manifest-path "@2@/crates/tmd-cli/Cargo.toml" --target-dir "$TMDCHECK_CARGO_TARGET" -p tmd-cli
            exec cargo test --offline --locked --manifest-path "@0@" --target-dir "$TMDCHECK_CARGO_TARGET" -p tmdcheck -p tmd-core
        '''.format(
            meson.project_source_root() / 'src-tauri' / 'Cargo.toml',
            meson.project_build_root(),
            meson.project_source_root(),
        ),
    ],
    env: [
        'TMDCHECK_LOCALEDIR=' + (meson.project_build_root() / 'po'),
    ],
    depends: tmdcheck_exe,
    timeout: 600,
)

node = find_program('node', required: false)
if node.found()
    test(
        'node-unit',
        bash,
        args: [
            '-euc', '''
                cd "@0@"
                exec node --experimental-strip-types --import ./tests/register-ts.mjs --test \
                    tests/i18n.test.ts \
                    tests/outline-edit.test.ts \
                    tests/vpath.test.ts \
                    tests/lifecycle.test.ts \
                    tests/history-header.test.ts \
                    tests/syntax-conformance.test.ts \
                    tests/design-source.test.ts \
                    tests/tmd-core.test.ts
            '''.format(meson.project_source_root()),
        ],
        timeout: 120,
    )
endif

# zfr is only needed for optional developer targets.
zfr = find_program('zfr', required: false)
if zfr.found()
    run_target(
        'posync',
        command: [
            zfr,
            'translate',
            '--sync',
            '-C', meson.project_source_root(),
        ],
    )

    run_target(
        'look',
        command: [
            zfr,
            'build',
            '--look',
            '-C', meson.project_source_root(),
            '-b', meson.project_build_root(),
        ],
    )
endif

run_target(
    'install-symlinks',
    command: [
        'bash',
        '-euc', '''
            prefix="@0@"
            bindir="@1@"
            datadir="@2@"
            mandir="@3@"
            mkdir -p "$bindir" "$datadir/bash-completion/completions" "$mandir/man1"
            sudo ln -sfn "@BUILD_ROOT@/tmdcheck" "$bindir/tmdcheck"
            sudo ln -sfn "@BUILD_ROOT@/tmd" "$bindir/tmd"
            sudo ln -sfn "@BUILD_ROOT@/tmdcheck.1" "$mandir/man1/tmdcheck.1"
            sudo ln -sfn "@SOURCE_ROOT@/tmdcheck.bash" "$datadir/bash-completion/completions/tmdcheck"
            sudo ln -sfn "@SOURCE_ROOT@/tmd.bash" "$datadir/bash-completion/completions/tmd"
            printf "Symlinks installed under %s\n" "$prefix"
        '''.format(get_option('prefix'), bindir, datadir, mandir),
    ],
)

run_target(
    'uninstall-symlinks',
    command: [
        'bash',
        '-euc', '''
            prefix="@0@"
            bindir="@1@"
            datadir="@2@"
            mandir="@3@"
            for p in "$bindir/tmdcheck" "$bindir/tmd" "$mandir/man1/tmdcheck.1" "$datadir/bash-completion/completions/tmdcheck" "$datadir/bash-completion/completions/tmd"
            do
                if [ -L "$p" ]; then
                    sudo rm -f "$p"
                    printf "Removed %s\n" "$p"
                else
                    printf "Skipped (not a symlink): %s\n" "$p"
                fi
            done
        '''.format(get_option('prefix'), bindir, datadir, mandir),
    ],
)
