# SPDX-License-Identifier: AGPL-3.0-or-later
# WiX MSI: <pkg>-<ver>.msi
#
# Native Windows: build.cmd → build.ps1 (cmd.exe / PowerShell).
# Linux: optional wixl; otherwise .build-host to Windows.
# Remote Windows: host.sh runs packaging\win32\wix\build.cmd via cmd/ps.

include ../../lib/common.mk

KIND    := wix
OUTDIR  := $(CURDIR)/out
STAGE   := $(CURDIR)/stage
WXS     := $(CURDIR)/product.wxs
FILES   := $(CURDIR)/files.wxs
ARTIFACT := $(OUTDIR)/$(NAME)-$(VERSION).msi

.PHONY: all local wixl clean

all:
	"$(HOST_SH)" run $(KIND) -- $(MAKE) -C "$(CURDIR)" local

local:
ifeq ($(OS),Windows_NT)
	cmd.exe /c "$(CURDIR)/build.cmd" -Name "$(NAME)" -Version "$(VERSION)" -SrcDir "$(SRCDIR)"
else
	@$(MAKE) -C "$(CURDIR)" wixl
endif

wixl: $(ARTIFACT)

$(ARTIFACT): $(WXS)
	mkdir -p "$(OUTDIR)" "$(STAGE)"
	@set -e; \
	if [ -d "$(CURDIR)/../mingw/stage" ] && [ -n "$$(find "$(CURDIR)/../mingw/stage" -type f 2>/dev/null | head -1)" ]; then \
		rm -rf "$(STAGE)" && mkdir -p "$(STAGE)" && cp -a "$(CURDIR)/../mingw/stage/." "$(STAGE)/"; \
	elif "$(HOST_SH)" can-local mingw; then \
		$(MAKE) -C "$(CURDIR)/../mingw" local; \
		rm -rf "$(STAGE)" && mkdir -p "$(STAGE)" && cp -a "$(CURDIR)/../mingw/stage/." "$(STAGE)/"; \
	else \
		echo "wix (wixl): need ../mingw/stage first" >&2; \
		exit 1; \
	fi; \
	if command -v heat >/dev/null 2>&1; then \
		heat dir "$(STAGE)" -gg -sfrag -srd -cg AppFiles -dr INSTALLDIR \
			-var var.StageDir -out "$(FILES)"; \
	else \
		python3 - "$(STAGE)" "$(FILES)" <<'PY'
import sys, uuid
from pathlib import Path
from xml.sax.saxutils import quoteattr
stage, out = Path(sys.argv[1]), Path(sys.argv[2])
ns = "http://schemas.microsoft.com/wix/2006/wi"
comps = []
def ident(prefix, rel):
    return prefix + uuid.uuid5(uuid.NAMESPACE_URL, rel).hex[:16]
def directory(rel):
    if rel == ".":
        return "INSTALLDIR"
    if rel == "bin":
        return "BINDIR"
    return ident("d", rel)
def tree(path):
    result = []
    for child in sorted(path.iterdir()):
        if child.is_dir():
            rel = child.relative_to(stage).as_posix()
            inner = "\n".join(tree(child))
            if rel == "bin":
                if inner:
                    result.append(f'    <DirectoryRef Id="BINDIR">\n{inner}\n    </DirectoryRef>')
            else:
                result.append(f'    <Directory Id="{directory(rel)}" Name={quoteattr(child.name)}>\n{inner}\n    </Directory>')
    return result
for path in sorted(stage.rglob("*")):
    if not path.is_file():
        continue
    rel = path.relative_to(stage).as_posix()
    cid = ident("c", rel)
    parent = directory(path.parent.relative_to(stage).as_posix())
    source = "$(var.StageDir)\\" + rel.replace("/", "\\")
    comps.append(
        f'    <Component Id="{cid}" Directory="{parent}" Guid="*">\n'
        f'      <File Id="{cid}f" Source={quoteattr(source)} KeyPath="yes" />\n'
        f'    </Component>'
    )
body = "\n".join(comps) or (
    '    <Component Id="Placeholder" Directory="INSTALLDIR" Guid="*">\n'
    '      <CreateFolder />\n'
    '    </Component>'
)
roots = []
bins = []
for child in sorted(stage.iterdir()):
    if not child.is_dir():
        continue
    rel = child.relative_to(stage).as_posix()
    inner = "\n".join(tree(child))
    if rel == "bin":
        if inner:
            bins.append(f'  <Fragment><DirectoryRef Id="BINDIR">\n{inner}\n</DirectoryRef></Fragment>')
    else:
        roots.append(f'    <Directory Id="{directory(rel)}" Name={quoteattr(child.name)}>\n{inner}\n    </Directory>')
directories = "\n".join(roots)
bin_fragment = "\n".join(bins)
out.write_text(
    '<?xml version="1.0" encoding="utf-8"?>\n'
    f'<Wix xmlns="{ns}">\n'
    '  <Fragment><DirectoryRef Id="INSTALLDIR">\n'
    f'{directories}\n'
    '  </DirectoryRef></Fragment>\n'
    f'{bin_fragment}\n'
    '  <Fragment>\n'
    '    <ComponentGroup Id="AppFiles">\n'
    f"{body}\n"
    "    </ComponentGroup>\n"
    "  </Fragment>\n"
    "</Wix>\n",
    encoding="utf-8",
)
PY
	fi; \
	if command -v wixl >/dev/null 2>&1; then \
		wixl -D PkgName=$(NAME) -D PkgVersion=$(VERSION) \
			-D StageDir="$(STAGE)" \
			-o "$(ARTIFACT)" "$(WXS)" "$(FILES)"; \
	else \
		echo "wix: on Unix use wixl, or build-host to a Windows machine (cmd/ps)" >&2; \
		exit 1; \
	fi
	@echo "$(ARTIFACT)"

clean:
	rm -rf "$(OUTDIR)" "$(STAGE)" "$(CURDIR)/build" "$(FILES)" "$(CURDIR)"/*.wixobj
