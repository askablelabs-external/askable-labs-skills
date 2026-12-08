#!/bin/sh
# Starts the uploader on macOS and Linux. The first start on a computer downloads the build for it from
# the release that release.txt names, checks it against the SHA-256 pinned there and caches it; later
# starts run the cached copy. stdout belongs to MCP, so every message goes to stderr.
set -u

here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd) || exit 1

say() { printf 'kw-uploader: %s\n' "$*" >&2; }
fail() {
  say "$*"
  exit 1
}
field() { awk -v key="$1" '$1 == key { print $2; exit }' "$here/release.txt"; }

case "$(uname -s)" in
Darwin)
  # A shell under Rosetta reports x86_64; the hardware flag still tells an Apple silicon Mac apart.
  if [ "$(/usr/sbin/sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ]; then target=darwin-arm64; else target=darwin-x64; fi
  default_cache="$HOME/Library/Caches/askable-kw-uploader"
  ;;
Linux)
  case "$(uname -m)" in
  x86_64 | amd64) target=linux-x64 ;;
  *) fail "this computer's processor ($(uname -m)) is not supported. The uploader runs on 64-bit Intel and AMD Linux." ;;
  esac
  default_cache="${XDG_CACHE_HOME:-$HOME/.cache}/askable-kw-uploader"
  ;;
*) fail "this operating system ($(uname -s)) is not supported." ;;
esac

version=$(field version)
url=$(field url)
sha=$(field "$target")
[ -n "$version" ] && [ -n "$url" ] && [ -n "$sha" ] || fail "the plugin's release.txt is incomplete. Reinstall the plugin."

root="${KW_UPLOADER_CACHE:-$default_cache}"
dir="$root/$sha"
binary="$dir/kw-uploader"
part="$dir/kw-uploader.gz.part"
lock="$dir/lock"
asset="$url/kw-uploader-$target.gz"
http="$dir/http.$$"
fetcher=''

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1"
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1"
  else
    openssl dgst -sha256 -r "$1"
  fi | awk '{ print $1 }'
}

# Downloads in the background so a stop signal from the host interrupts the wait, and resumes a
# partial file left by an earlier start. curl leaves the final HTTP status in $http.
fetch() {
  rm -f "$http"
  if command -v curl >/dev/null 2>&1; then
    curl --fail --location --silent --show-error --connect-timeout 15 --retry 2 --continue-at - \
      --write-out '%{http_code}' --output "$part" "$asset" </dev/null >"$http" &
  elif command -v wget >/dev/null 2>&1; then
    wget --quiet --continue --timeout=15 --tries=3 --output-document="$part" "$asset" </dev/null &
  else
    say "neither curl nor wget is installed, so the uploader cannot be downloaded."
    return 127
  fi
  fetcher=$!
  wait "$fetcher"
  status=$?
  fetcher=''
  return "$status"
}

# Unpacks the download and keeps it only when it matches its pin. False when it is incomplete or wrong.
finish() {
  [ -s "$part" ] || return 1
  unpacked="$dir/kw-uploader.$$.tmp"
  if gzip -dc "$part" >"$unpacked" 2>/dev/null && [ "$(sha256_of "$unpacked")" = "$sha" ]; then
    chmod 755 "$unpacked" && mv -f "$unpacked" "$binary" && rm -f "$part"
    return
  fi
  rm -f "$unpacked"
  return 1
}

download_failed() {
  if [ "$(cat "$http" 2>/dev/null)" = 404 ]; then
    fail "version $version of the uploader is not published yet. Try again in a few minutes. If it keeps failing, contact the Askable team."
  fi
  fail "could not download the uploader for version $version from $asset. Check the internet connection, then start the uploader again. If it keeps failing, contact the Askable team."
}

install() {
  finish && return
  fetch
  status=$?
  # The server would not resume the partial file (a 416, or curl's 33 or 36), so start it afresh.
  if [ "$status" -ne 0 ] && { [ "$(cat "$http" 2>/dev/null)" = 416 ] || [ "$status" -eq 33 ] || [ "$status" -eq 36 ]; }; then
    rm -f "$part"
    fetch
    status=$?
  fi
  [ "$status" -eq 0 ] || download_failed
  finish && return
  # A complete download that does not match can only be a corrupt partial file from an earlier start.
  rm -f "$part"
  fetch || download_failed
  finish && return
  rm -f "$part"
  fail "the downloaded uploader did not match its pinned SHA-256, so it was deleted. Contact the Askable team."
}

prune() {
  find "$root" -mindepth 1 -maxdepth 1 -type d ! -name "$sha" -mtime +30 -exec rm -rf {} + 2>/dev/null || :
}

release_lock() {
  [ -n "$fetcher" ] && kill "$fetcher" 2>/dev/null
  rm -rf "$lock" "$http"
}

lock_is_stale() {
  owner=$(cat "$lock/pid" 2>/dev/null) || owner=''
  if [ -n "$owner" ]; then
    ! kill -0 "$owner" 2>/dev/null
  else
    # Its owner may sit between creating the lock and writing its pid, so only an old one is stale.
    [ -n "$(find "$lock" -prune -mmin +1 2>/dev/null)" ]
  fi
}

mkdir -p "$dir" || fail "could not create the folder $dir."
touch "$dir" 2>/dev/null

waited=0
while [ ! -x "$binary" ]; do
  if mkdir "$lock" 2>/dev/null; then
    echo "$$" >"$lock/pid"
    trap release_lock EXIT
    trap 'exit 129' HUP
    trap 'exit 130' INT
    trap 'exit 143' TERM
    if [ ! -x "$binary" ]; then
      if [ -s "$part" ]; then
        say "resuming the download of the uploader."
      else
        say "downloading the uploader for this computer, which happens once per version (about 40 to 50 MB)."
      fi
      install
      prune
    fi
    release_lock
    trap - EXIT HUP INT TERM
    break
  fi
  if lock_is_stale; then
    rm -rf "$lock"
    continue
  fi
  [ "$waited" -eq 0 ] && say "another start of the uploader is downloading it; waiting for that to finish."
  waited=$((waited + 1))
  [ "$waited" -le 600 ] || fail "gave up waiting for another start of the uploader to finish downloading it."
  sleep 1
done

exec "$binary" "$@"
