#!/usr/bin/env bash
# Sign the desktop release CI built and publish it to the dev deployment, from
# the machine that holds the offline release key: the runner's
# (scripts/runner/publish-dev.sh), which signs the desktop app too.
#
#   DEV_SSH_HOST=oppenheimer-dev DEV_HOSTNAME=dev.example.com \
#     scripts/desktop/publish-dev.sh 0.1.0-beta.1 ~/secure/runner-release.key
#
# It downloads what the `Release desktop` workflow attached to the GitHub
# release desktop-v<version>, signs the manifest here, and streams those same
# files to `oppctl publish-desktop -`, which checks every one of them again.
# A version with a pre-release part goes to beta, any other to stable.
# RELEASE_DIR=<dir> publishes local files instead of the GitHub release.
set -euo pipefail

usage="usage: publish-dev.sh <version> <release key>"
VERSION="${1:?$usage}"
KEY="${2:?$usage}"
SSH_HOST="${DEV_SSH_HOST:?set DEV_SSH_HOST to the server (e.g. oppenheimer-dev)}"
HOSTNAME_PUBLIC="${DEV_HOSTNAME:?set DEV_HOSTNAME to the public hostname (e.g. dev.example.com)}"
SIGN="$(cd "$(dirname "$0")/../runner" && pwd)/sign-release.sh"
case "$VERSION" in *-*) CHANNEL=beta ;; *) CHANNEL=stable ;; esac

die() {
	echo "error: $*" >&2
	exit 1
}
[ -r "$KEY" ] || die "cannot read the release key $KEY"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
if [ -n "${RELEASE_DIR:-}" ]; then
	cp "$RELEASE_DIR/$CHANNEL.json" "$RELEASE_DIR/SHA256SUMS" "$RELEASE_DIR"/Oppenheimer-"$VERSION"-* "$work/"
else
	echo "==> downloading desktop-v$VERSION from GitHub"
	gh release download "desktop-v$VERSION" -D "$work" -p "Oppenheimer-$VERSION-*" -p SHA256SUMS -p "$CHANNEL.json"
fi
manifest="$work/$CHANNEL.json"
[ -s "$manifest" ] || die "desktop-v$VERSION has no $CHANNEL.json"
jq -e --arg v "$VERSION" --arg c "$CHANNEL" '.version == $v and .channel == $c' "$manifest" >/dev/null ||
	die "$CHANNEL.json is not the $CHANNEL manifest of $VERSION"

# A release signed by a key its own app does not trust installs, then never updates.
keys="$(jq -r '.publicKeys | join(" ")' "$manifest")"
"$SIGN" "$manifest" "$KEY"
"$SIGN" --verify "$manifest" "$manifest.sig" "$keys" ||
	die "desktop-v$VERSION was built to trust \"$keys\", which does not include $KEY's public key"

echo "==> publishing desktop $VERSION ($CHANNEL) to $SSH_HOST"
# COPYFILE_DISABLE keeps macOS's tar from adding AppleDouble entries.
(cd "$work" && COPYFILE_DISABLE=1 tar -cf - -- *) |
	ssh "admin@$SSH_HOST" sudo -u deploy oppctl publish-desktop -
echo "==> download it from:"
jq -r '.artifacts | to_entries[] | select(.key | endswith("/installer") or startswith("linux/")) | "    " + .value.url' "$manifest"
