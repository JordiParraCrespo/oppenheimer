# shellcheck shell=bash
# What `oppctl publish-release` and `oppctl publish-desktop` share: reading a
# release that was handed over, checking it against its signed manifest, and
# keeping the sets it is served from. Sourced by both, after oppctl, whose
# helpers (die, ok, log) it uses; `oppctl setup` installs it beside them with
# scripts/runner/sign-release.sh, the one signature check.
#
# The caller sets PUBLISH_OPENSSL, PUBLISH_MAX_BYTES, what stdin may carry, and
# KEEP_RELEASE_SETS, how many sets stay on disk.

PUBLIC="$ROOT/public"

# sign-release.sh: beside this file once installed, in the checkout otherwise.
sign_release() {
  local here bin
  here="$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"
  for bin in "$here/sign-release.sh" "$here/../../../scripts/runner/sign-release.sh"; do
    [ -x "$bin" ] && { OPENSSL="$PUBLISH_OPENSSL" "$bin" "$@"; return; }
  done
  die "no sign-release.sh beside $here; re-run 'oppctl setup' from a checkout"
}

# An OpenSSL that can verify Ed25519 over raw bytes (3.x), found the way the
# installer finds one. Ubuntu's is; macOS's LibreSSL, where tests may run, is not.
release_openssl() {
  local candidate
  for candidate in openssl /opt/homebrew/opt/openssl@3/bin/openssl /usr/local/opt/openssl@3/bin/openssl; do
    if command -v "$candidate" >/dev/null 2>&1 && "$candidate" version 2>/dev/null | grep -q '^OpenSSL 3'; then
      printf '%s' "$candidate"; return 0
    fi
  done
  return 1
}

file_sha256() { if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }

# The release keys stamped into an installer (scripts/runner/release.sh).
installer_keys() { sed -n 's/^RELEASE_PUBLIC_KEYS="\([^"]*\)"$/\1/p' "$1" | head -n1; }

# artifact_files <manifest> — the file name of every artifact it names.
artifact_files() { jq -r '.artifacts[].url | sub(".*/"; "")' "$1"; }

# check_artifacts <dir> <channel> <base URL> <file name regex> — the manifest is
# one of that channel, and every artifact it names is served from <base URL>
# and in <dir> with the digest and size it signed.
check_artifacts() {
  local dir="$1" channel="$2" base="$3" names="$4" name file url want got size
  jq -e --arg c "$channel" '.schema == "oppenheimer.release/v1" and .channel == $c
      and (.version | type == "string" and length > 0) and (.artifacts | type == "object" and length > 0)' \
      "$dir/$channel.json" >/dev/null 2>&1 \
    || die "$channel.json is not an oppenheimer.release/v1 manifest for the $channel channel"
  while IFS=$'\t' read -r name url want size; do
    file="${url##*/}"
    [ "$url" = "$base/$file" ] \
      || die "$channel.json points $name at $url, not at $base/ (build it with RELEASE_BASE_URL=https://$DEV_HOSTNAME/releases)"
    [[ "$file" =~ $names ]] || die "$channel.json names an artifact this server does not serve: $file"
    [ -f "$dir/$file" ] || die "$channel.json names $file, which is not in the release"
    got="$(file_sha256 "$dir/$file")"
    # A carried channel and an incoming one naming the same file with
    # different bytes (the same version rebuilt) land here too.
    [ "$got" = "$want" ] || die "$file does not match $channel.json: sha256 $got, the manifest signed $want; refusing"
    [ "$(wc -c < "$dir/$file" | tr -d ' ')" = "$size" ] || die "$file is not the size $channel.json signed ($size bytes)"
  done < <(jq -r '.artifacts | to_entries[] | [.key, .value.url, .value.sha256, (.value.size | tostring)] | @tsv' "$dir/$channel.json")
}

# check_nothing_else <dir> <expected names, spaced> — SHA256SUMS agrees with the
# files, and there is no file beyond the expected ones.
check_nothing_else() {
  local dir="$1" expected="$2" want f
  if [ -e "$dir/SHA256SUMS" ]; then
    while read -r want f; do
      f="${f#./}"
      [ -f "$dir/$f" ] && [ "$(file_sha256 "$dir/$f")" = "$want" ] || die "SHA256SUMS disagrees with $f"
    done < "$dir/SHA256SUMS"
  fi
  for f in "$dir"/*; do
    case "$expected" in
      *" ${f##*/} "*) ;;
      *) die "the release has ${f##*/}, which no manifest names; refusing to publish it" ;;
    esac
  done
}

# receive_tar <dir> — stdin, a tar of the release's files, into <dir>. Every
# member is checked before anything is extracted: a regular file, named by a
# single path segment, once. A stream past the ceiling is refused, never cut.
receive_tar() {
  local dir="$1" archive="$1.tar" size names types name n=0 seen=" "
  head -c "$((PUBLISH_MAX_BYTES + 1))" > "$archive"
  size="$(wc -c < "$archive" | tr -d ' ')"
  [ "$size" -le "$PUBLISH_MAX_BYTES" ] || die "stdin carries more than $PUBLISH_MAX_BYTES bytes; refusing"
  names="$(tar -tf "$archive" 2>/dev/null)" || die "stdin is not a tar of the release directory"
  types="$(tar -tvf "$archive" 2>/dev/null | cut -c1)" || die "stdin is not a tar of the release directory"
  [ "$(printf '%s\n' "$names" | wc -l)" = "$(printf '%s\n' "$types" | wc -l)" ] || die "could not list the tar on stdin"
  while IFS= read -r name; do
    n=$((n + 1))
    local type; type="$(printf '%s\n' "$types" | sed -n "${n}p")"
    case "$name" in ./ | .) [ "$type" = d ] && continue ;; esac
    name="${name#./}"
    [[ "$name" =~ ^[A-Za-z0-9_+-][A-Za-z0-9._+-]*$ ]] \
      || die "the tar on stdin has a member named \"$name\"; only the release's own files, at its top level, are accepted"
    [ "$type" = - ] || die "the tar on stdin has $name, which is not a regular file; refusing"
    case "$seen" in *" $name "*) die "the tar on stdin has $name twice; refusing" ;; esac
    seen="$seen$name "
  done <<< "$names"
  mkdir -p "$dir"
  tar -xf "$archive" -C "$dir" --no-same-owner --no-same-permissions || die "could not extract the tar on stdin"
  rm -f "$archive"
}

# read_release <dir | -> <into> — the release as it was handed over, a
# directory or a tar on stdin, copied into <into>.
read_release() {
  local src="$1" into="$2"
  if [ "$src" = - ]; then
    [ ! -t 0 ] || die "pipe a tar of the release directory into stdin"
    receive_tar "$into"
  else
    [ -d "$src" ] || die "no such directory: $src"
    [ -z "$(find "$src" -mindepth 1 \( ! -type f -o -path "$src/*/*" \) -print -quit)" ] \
      || die "$src holds something other than plain files (a directory or a link); refusing"
    mkdir "$into"
    cp -p "$src"/* "$into/"
  fi
}

# carry_channels <live set> <next set> <incoming channels> — every channel this
# publish does not bring, as it is live now, into the next set.
carry_channels() {
  local live="$1" next="$2" incoming="$3" other f
  for other in stable beta; do
    case " $incoming " in *" $other "*) continue ;; esac
    [ -s "$live/$other.json" ] && [ -s "$live/$other.json.sig" ] || continue
    for f in "$other.json" "$other.json.sig" $(artifact_files "$live/$other.json"); do
      # A file the publish brings itself stays; the check compares its bytes
      # with what the carried manifest signed.
      [ -e "$next/$f" ] || [ ! -f "$live/$f" ] || ln "$live/$f" "$next/$f" 2>/dev/null || cp -p "$live/$f" "$next/$f"
    done
    log "carrying the live $other channel ($(jq -r .version "$live/$other.json")) into the new set"
  done
}

# prune_sets <sets directory> <live set> — keep the newest few, and the live one.
prune_sets() {
  local sets="$1" live="$2" f
  find "$sets" -mindepth 1 -maxdepth 1 -type d ! -name '.*' -printf '%f\n' | sort -r | tail -n +$((KEEP_RELEASE_SETS + 1)) \
    | while read -r f; do [ "$f" = "$live" ] || rm -rf "${sets:?}/$f"; done
}
