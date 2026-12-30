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
# RELEASE_DIR=<dir> publishes local files instead of the GitHub release.
set -euo pipefail

usage="usage: publish-dev.sh <version> <release key>"
VERSION="${1:?$usage}"
KEY="${2:?$usage}"
SSH_HOST="${DEV_SSH_HOST:?set DEV_SSH_HOST to the server (e.g. oppenheimer-dev)}"
HOSTNAME_PUBLIC="${DEV_HOSTNAME:?set DEV_HOSTNAME to the public hostname (e.g. dev.example.com)}"
# shellcheck source=scripts/runner/publish-common.sh
. "$(dirname "$0")/../runner/publish-common.sh"
[ -r "$KEY" ] || die "cannot read the release key $KEY"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
if [ -n "${RELEASE_DIR:-}" ]; then
	cp "$RELEASE_DIR"/*.json "$RELEASE_DIR/SHA256SUMS" "$RELEASE_DIR"/Oppenheimer-"$VERSION"-* "$work/"
else
	echo "==> downloading desktop-v$VERSION from GitHub"
	gh release download "desktop-v$VERSION" -D "$work" -p "Oppenheimer-$VERSION-*" -p SHA256SUMS -p "*.json"
fi
# The build chose the channel; its one manifest is named after it.
manifests=("$work"/*.json)
[ "${#manifests[@]}" = 1 ] && [ -s "${manifests[0]}" ] || die "desktop-v$VERSION must have one manifest, stable.json or beta.json"
manifest="${manifests[0]}"
CHANNEL="$(basename "$manifest" .json)"
check_manifest "$work" "$VERSION" "$CHANNEL"
sign_manifest "$manifest" "$KEY" "$(jq -r '.publicKeys | join(" ")' "$manifest")"

echo "==> publishing desktop $VERSION ($CHANNEL) to $SSH_HOST"
send_release "$work" "$SSH_HOST" publish-desktop
echo "==> download it from https://$HOSTNAME_PUBLIC:"
jq -r '.artifacts | to_entries[] | select(.key | endswith("/installer") or startswith("linux/")) | "    " + .value.url' "$manifest"
