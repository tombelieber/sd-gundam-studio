#!/bin/sh
set -eu
cd "$(dirname "$0")"
out=$(mktemp -d)
trap 'rm -f "$out/verify.mjs"; rmdir "$out"' EXIT
../node_modules/.bin/esbuild verify.mjs --bundle --platform=node --format=esm --outfile="$out/verify.mjs"
node "$out/verify.mjs" "${1:?pass the folder containing the three rigs}"
