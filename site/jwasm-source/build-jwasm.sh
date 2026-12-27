#!/usr/bin/env bash
# Usage: build-jwasm.sh [patched jwasm source folder]
# Needs git and Zig ("zig" on PATH, or set ZIG="python3 -m ziglang").
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
commit=b2d4720
src=${1:-}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
if [[ -z $src ]]; then
    src=$work/jwasm
    git clone -q https://github.com/Baron-von-Riedesel/JWasm.git "$src"
    git -C "$src" checkout -q "$commit"
    git -C "$src" apply "$here/jwasm-masm-compat.patch"
fi
mapfile -t files < <(grep -oE '/[a-z0-9]+\.o' "$src/gccmod.inc" | sed 's#^/##; s#\.o$##' | sort -u)
sources=("$src/src/main.c")
for f in "${files[@]}"; do [[ $f == main ]] || sources+=("$src/src/$f.c"); done
read -ra zig <<<"${ZIG:-zig}"
flags=(-target wasm32-wasi -O2 -std=gnu99 -w -DNDEBUG -D__UNIX__
    -D_WASI_EMULATED_SIGNAL -D_WASI_EMULATED_PROCESS_CLOCKS
    -I"$here/wasm-compat" -I"$src/src/H" -include sys/mman.h)
mkdir -p "$work/obj"
compile() { local out=$1 file=$2; shift 2; "$@" -c "$file" -o "$out/$(basename "$file" .c).o"; }
export -f compile
printf '%s\0' "${sources[@]}" | xargs -0 -P "${JOBS:-3}" -I{} \
    bash -c 'compile "$@"' _ "$work/obj" {} "${zig[@]}" cc "${flags[@]}"
"${zig[@]}" cc -target wasm32-wasi "$work"/obj/*.o \
    -lwasi-emulated-signal -lwasi-emulated-process-clocks \
    -Wl,--stack,1048576 -s -o "$here/../site/jwasm.wasm"
cp "$src/Html/License.html" "$here/../site/jwasm-license.html"
rm -rf "$here/../site/jwasm-source"
mkdir -p "$here/../site/jwasm-source"
cp -r "$here/jwasm-masm-compat.patch" "$here/wasm-compat" "$here/build-jwasm.sh" "$here/../site/jwasm-source/"
ls -la "$here/../site/jwasm.wasm"
