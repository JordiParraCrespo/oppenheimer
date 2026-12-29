# shellcheck shell=bash
# `oppctl publish-desktop`: put a signed desktop release where the app is
# downloaded from and updates itself. Sourced by oppctl, and installed beside
# publish-release.sh, whose checks and helpers it uses.
#
#   public/.desktop/<stamp>-<version>/   one set per publish: the channel
#                                        manifests, their .sig, the artifacts
#   public/desktop → .desktop/<set>      the live set, served as /releases/desktop/
#
# Apart from the runner's sets, so neither publish copies or replaces the
# other's. The key is the runner's: the ones its published install.sh carries.

# shellcheck source=deploy/dev/bin/publish-release.sh
. "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/publish-release.sh"

DESKTOP_SETS="$PUBLIC/.desktop"
# Two macOS builds, each as a disk image and an archive, and a Linux one: about
# 600 MB, times the sets kept.
PUBLISH_MAX_BYTES=1500000000
KEEP_RELEASE_SETS=2

# check_desktop_set <dir> — every manifest signed by a key the published
# runner's installer carries, every artifact as signed, and nothing else.
check_desktop_set() {
  local dir="$1" keys channel expected=" SHA256SUMS "
  [ -s "$PUBLIC/install.sh" ] || die "no runner release is published, so there is no install.sh to take the release keys from"
  keys="$(installer_keys "$PUBLIC/install.sh")"
  for channel in stable beta; do
    [ -e "$dir/$channel.json" ] || continue
    [ -s "$dir/$channel.json.sig" ] || die "$channel.json has no $channel.json.sig; an unsigned manifest is never published"
    sign_release --verify "$dir/$channel.json" "$dir/$channel.json.sig" "$keys" \
      || die "$channel.json.sig does not verify against the published release keys; refusing"
    check_artifacts "$dir" "$channel" "https://$DEV_HOSTNAME/releases/desktop" '^Oppenheimer-[0-9A-Za-z._-]+\.(dmg|zip|AppImage)$'
    expected="$expected$channel.json $channel.json.sig $(artifact_files "$dir/$channel.json" | tr '\n' ' ')"
    ok "$channel.json $(jq -r .version "$dir/$channel.json") is signed and every artifact matches it"
  done
  check_nothing_else "$dir" "$expected"
}

cmd_publish_desktop() {
  local src="" check_only="" arg usage="usage: oppctl publish-desktop [--check] <dir | - for a tar on stdin>"
  for arg in "$@"; do
    case "$arg" in
      --check) check_only=1 ;;
      -) src=- ;;
      -*) die "$usage" ;;
      *) src="$arg" ;;
    esac
  done
  [ -n "$src" ] || die "$usage"
  load_host_env
  [ -n "${DEV_HOSTNAME:-}" ] || die "DEV_HOSTNAME is empty in $CONFIG/host.env"
  PUBLISH_OPENSSL="$(release_openssl)" || die "no OpenSSL 3 here, so a manifest signature cannot be checked"
  if [ -z "$check_only" ]; then lock; fi

  local work channel incoming live version stamp set n=1
  install -d -m 0755 "$DESKTOP_SETS"
  work="$(mktemp -d "$DESKTOP_SETS/.incoming.XXXXXX")"
  # shellcheck disable=SC2064 # the path is fixed now, on purpose
  trap "rm -rf '$work'" EXIT
  read_release "$src" "$work/set"
  incoming=""
  for channel in stable beta; do
    if [ -e "$work/set/$channel.json" ]; then incoming="$incoming $channel"; fi
  done
  # One release is one version, so one channel.
  case "$incoming" in " stable" | " beta") channel="${incoming# }" ;; *) die "the release must hold one of stable.json and beta.json" ;; esac
  chmod 0755 "$work/set"
  chmod 0644 "$work/set"/*

  live="$(readlink -f "$PUBLIC/desktop" 2>/dev/null || true)"
  if [ -d "$live" ]; then carry_channels "$live" "$work/set" "$incoming"; fi
  check_desktop_set "$work/set"
  [ -z "$check_only" ] || { ok "would publish (--check: nothing changed)"; return 0; }

  version="$(jq -r .version "$work/set/$channel.json")"
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  set="$stamp-$version"
  while [ -e "$DESKTOP_SETS/$set" ]; do set="$stamp-$version.$n"; n=$((n + 1)); done
  mv -T "$work/set" "$DESKTOP_SETS/$set"
  ln -sfn ".desktop/$set" "$PUBLIC/.desktop.next"
  mv -Tf "$PUBLIC/.desktop.next" "$PUBLIC/desktop"
  prune_sets "$DESKTOP_SETS" "$set"
  ok "desktop $version is live on the $channel channel at https://$DEV_HOSTNAME/releases/desktop/"
}
