#!/usr/bin/env bash
set -euo pipefail

destination=$1
mkdir -p "$destination"
work=$(mktemp -d "$destination/download.XXXXXXXX")
trap 'rm -rf "$work"' EXIT

download() {
  local coordinate=$1 checksum=$2 file
  file=${coordinate##*/}
  if [[ -f "$destination/$file" ]] &&
    printf '%s  %s\n' "$checksum" "$destination/$file" | shasum -a 256 -c - >/dev/null 2>&1; then
    printf '%s\n' "$destination/$file"
    return
  fi
  curl --fail --silent --show-error --retry 2 --max-time 60 \
    "https://repo.maven.apache.org/maven2/$coordinate" -o "$work/$file"
  printf '%s  %s\n' "$checksum" "$work/$file" | shasum -a 256 -c - >&2
  mv "$work/$file" "$destination/$file"
  printf '%s\n' "$destination/$file"
}

download com/squareup/okhttp3/okhttp-jvm/5.5.1/okhttp-jvm-5.5.1.jar \
  4039527bd1f2e40b66e20b0e52c689cf56074b938ea02678141495f5160f1047
download com/squareup/okhttp3/okhttp-dnsoverhttps/5.5.1/okhttp-dnsoverhttps-5.5.1.jar \
  10ee7118a490e3b602fdbb2b07786b82a2c62d45bf315f5961bc3f1a6dfeb9ae
download com/squareup/okio/okio-jvm/3.18.1/okio-jvm-3.18.1.jar \
  b97b640557a650d15411f2be29aef558c4e422a83653cb18ba494311dbed18be
download org/jetbrains/kotlin/kotlin-stdlib/2.1.21/kotlin-stdlib-2.1.21.jar \
  263bdc679e1f62012db7b091796279b6d71cf36f4797a98ff1ace05835f201c8
