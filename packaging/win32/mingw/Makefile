# SPDX-License-Identifier: AGPL-3.0-or-later
# Portable Windows build: desktop executable, CLI executable, and ZIP archive.
#
# Native Windows/MSYS uses the installed Rust Windows toolchain.
# Linux cross-compiles with x86_64-w64-mingw32-gcc.

include ../../lib/common.mk

KIND    := mingw
OUTDIR  := $(CURDIR)/out
STAGE   := $(CURDIR)/stage
BUILD   := $(CURDIR)/build
ARTIFACT := $(OUTDIR)/$(NAME)_mingw-$(VERSION).exe

.PHONY: all local stage exe clean

all:
	"$(HOST_SH)" run $(KIND) -- $(MAKE) -C "$(CURDIR)" local

local:
	bash "$(SRCDIR)/scripts/package-windows.sh" "$(BUILD)" "$(STAGE)" "$(OUTDIR)" "$(NAME)" "$(VERSION)"

stage: local
exe: local

clean:
	rm -rf "$(OUTDIR)" "$(STAGE)" "$(BUILD)"
