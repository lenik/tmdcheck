# Version is injected by packaging/rpm/Makefile via `zfr version`.
# RPM Version cannot contain '-'; use `zfr version -r` (hyphens → '_').
# srcversion is the unsanitized Meson/git version and names the tarball.
%{!?version:%global version 0.0.0}
%{!?srcversion:%global srcversion %{version}}

Name:           tmdcheck
Version:        %{version}
Release:        1%{?dist}
Summary:        Todo-markdown applet and daily Markdown editor

License:        AGPL-3.0-or-later
URL:            https://github.com/lenik/tmdcheck
Packager:       Lenik (谢继雷) <tmdcheck@bodz.net>
Source0:        %{name}-%{srcversion}.tar.xz

BuildRequires:  meson
BuildRequires:  ninja-build
BuildRequires:  gettext
BuildRequires:  asciidoctor
BuildRequires:  rust
BuildRequires:  cargo
BuildRequires:  nodejs
BuildRequires:  npm
BuildRequires:  pkgconf
BuildRequires:  gtk3-devel
BuildRequires:  webkit2gtk4.1-devel
BuildRequires:  librsvg2-devel
BuildRequires:  libayatana-appindicator-gtk3-devel
BuildRequires:  openssl-devel

Requires:       webkit2gtk4.1
Requires:       gtk3
Requires:       libayatana-appindicator-gtk3

%description
tmdcheck renders Markdown with GitHub-style task lists and lets you click a
checkbox to toggle items in the file. It is also a daily Markdown editor.

%prep
%setup -q -n %{name}-%{srcversion}

%build
export PATH="/usr/local/bin:$PATH"
export CARGO_PROFILE_RELEASE_DEBUG=line-tables-only
export CARGO_PROFILE_RELEASE_STRIP=none
REAL_LOGIN=$(id -un)
if [ "$REAL_LOGIN" = root ]; then
    REAL_LOGIN=${SUDO_USER:-${LOGNAME:-${USER:-$REAL_LOGIN}}}
fi
REAL_HOME=$(getent passwd "$REAL_LOGIN" | cut -d: -f6)
if [ -n "$REAL_HOME" ]; then
    export PATH="$REAL_HOME/.cargo/bin:$REAL_HOME/.local/share/pnpm/bin:$REAL_HOME/.local/bin:$PATH"
    export CARGO_HOME="${CARGO_HOME:-$REAL_HOME/.cargo}"
    export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$REAL_HOME/.cargo/target}"
    export SCCACHE_DIR="${SCCACHE_DIR:-$REAL_HOME/.cache/sccache}"
fi
meson setup build \
    --prefix=%{_prefix} \
    --bindir=%{_bindir} \
    --datadir=%{_datadir} \
    --mandir=%{_mandir} \
    --sysconfdir=%{_sysconfdir} \
    --localstatedir=%{_localstatedir} \
    --buildtype=plain
meson compile -C build

%install
meson install -C build --destdir=%{buildroot}

%files
%{_bindir}/tmdcheck
%{_bindir}/tmd
%{_bindir}/tmdcheck-panel
%{_datadir}/mate-panel/*
%{_datadir}/dbus-1/*
%{_datadir}/bash-completion/completions/tmdcheck
%{_datadir}/bash-completion/completions/tmd
%{_datadir}/applications/tmdcheck.desktop
%{_datadir}/mime/*
%{_datadir}/metainfo/net.bodz.tmdcheck.metainfo.xml
%{_datadir}/icons/hicolor/*/apps/tmdcheck.*
%{_datadir}/pixmaps/tmdcheck.png
%{_mandir}/man1/tmdcheck.1*
%{_mandir}/*/man1/tmdcheck*.1*
%{_datadir}/doc/%{name}/
%{_datadir}/tmdcheck/
%{_datadir}/locale/*/LC_MESSAGES/tmdcheck.mo

%changelog
* Wed Dec 16 2026 Lenik (谢继雷) <tmdcheck@bodz.net>
- Package the Tauri todo-markdown applet and editor.
