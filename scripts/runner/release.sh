#!/usr/bin/env bash
# Build the runner's release artifacts for every supported target and write
# the manifest the hosts read. Signing is a separate, offline step:
# scripts/runner/sign-release.sh.
#
#   RELEASE_PUBLIC_KEYS=<key> RELEASE_BASE_URL=https://<host>/releases \
#     scripts/runner/release.sh 1.2.3 [stable|beta]
#
# Both variables are required. RELEASE_PUBLIC_KEYS is the public half of the
# offline key (`sign-release.sh --pubkey`), space-separated when a second one
# is being rolled in; RELEASE_BASE_URL is where the manifest and artifacts
# will be served, which every artifact URL in the manifest is built from.
#
# macOS archives carry the binary inside OppenheimerRunner.app, signed with a
# Developer ID and notarized, because macOS keeps a permission for a signed
# bundle's identity and loses it for a bare binary on every update. That needs
# rcodesign (or RCODESIGN=<path>) and:
#
#   MACOS_SIGN_P12           the Developer ID Application certificate, .p12
#   MACOS_SIGN_P12_PASSWORD  its password (MACOS_SIGN_P12_PASSWORD_FILE works too)
#   MACOS_NOTARY_KEY         an App Store Connect API key, as the JSON file
#                            `rcodesign encode-app-store-connect-api-key` writes
#
# Without them the build stops, unless MACOS_UNSIGNED=1 asks for bundles with
# only the linker's ad-hoc signature: fine to test with, and every Mac that
# installs one asks for its permissions again after each update.
#
# Output, in dist/runner/:
#   runner_<version>_<os>_<arch>.tar.gz   one static binary each, in a bundle on macOS
#   SHA256SUMS                            what a person verifies by hand
#   <channel>.json                        the manifest, still unsigned
#   install.sh                            the installer, release keys stamped in
set -euo pipefail

VERSION="${1:?usage: release.sh <version> [channel]}"
CHANNEL="${2:-stable}"
MIN_SUPPORTED="${MIN_SUPPORTED:-}"
# Where hosts will fetch from. No default: a manifest whose URLs point at a
# host that does not serve it installs nowhere, and the runner refuses an
# artifact that is not on the release host it was registered with.
BASE_URL="${RELEASE_BASE_URL:-}"
# The public half of the offline signing key, compiled into every binary so
# the update path does not depend on the network to know what to trust.
PUBLIC_KEYS="${RELEASE_PUBLIC_KEYS:-}"

case "$CHANNEL" in
stable | beta) ;;
*) echo "error: unknown channel $CHANNEL; use stable or beta" >&2; exit 1 ;;
esac
if [ -z "$PUBLIC_KEYS" ]; then
	echo "error: RELEASE_PUBLIC_KEYS is empty. Binaries built without a release key refuse every" >&2
	echo "       update; print it with: scripts/runner/sign-release.sh --pubkey <key file>" >&2
	exit 1
fi
"$(cd "$(dirname "$0")" && pwd)/sign-release.sh" --check-keys "$PUBLIC_KEYS" || {
	echo "error: RELEASE_PUBLIC_KEYS must hold base64 Ed25519 public keys (sign-release.sh --pubkey)" >&2
	exit 1
}
# Space-separated on one line: the linker's -X carries one quoted value, and
# the runner's selfupdate.ParsePublicKeys splits the block on any whitespace.
PUBLIC_KEYS="$(printf '%s' "$PUBLIC_KEYS" | tr -s ' \t\n' ' ' | sed 's/^ //; s/ $//')"
case "$BASE_URL" in
https://?*) BASE_URL="${BASE_URL%/}" ;;
"") echo "error: RELEASE_BASE_URL is empty; set it to where hosts will fetch the release, e.g. https://dev.example.com/releases" >&2; exit 1 ;;
*) echo "error: RELEASE_BASE_URL must be https://, got $BASE_URL" >&2; exit 1 ;;
esac

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BUNDLE="OppenheimerRunner.app"
RCODESIGN="${RCODESIGN:-rcodesign}"
P12_PASSWORD_FILE="${MACOS_SIGN_P12_PASSWORD_FILE:-}"
if [ "${MACOS_UNSIGNED:-}" != 1 ]; then
	missing=""
	[ -n "${MACOS_SIGN_P12:-}" ] || missing="$missing MACOS_SIGN_P12"
	[ -n "${MACOS_SIGN_P12_PASSWORD:-}" ] || [ -n "$P12_PASSWORD_FILE" ] || missing="$missing MACOS_SIGN_P12_PASSWORD"
	[ -n "${MACOS_NOTARY_KEY:-}" ] || missing="$missing MACOS_NOTARY_KEY"
	if [ -n "$missing" ]; then
		echo "error: the macOS bundles cannot be signed and notarized: set$missing." >&2
		echo "       MACOS_UNSIGNED=1 builds them unsigned, and every Mac then asks for its permissions" >&2
		echo "       again after each update." >&2
		exit 1
	fi
	command -v "$RCODESIGN" >/dev/null || { echo "error: $RCODESIGN is not installed; set RCODESIGN=<path>" >&2; exit 1; }
fi
case "$VERSION" in
*[!A-Za-z0-9.+-]*) echo "error: version $VERSION has characters a bundle's Info.plist cannot hold" >&2; exit 1 ;;
esac

# bundle <binary> <dir> — wrap the binary in $BUNDLE under <dir>, then sign
# and notarize it. The ticket is stapled into the bundle, so a Mac checks it
# without asking Apple.
bundle() {
	local app="$2/$BUNDLE"
	mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
	mv "$1" "$app/Contents/MacOS/runner"
	# The icon macOS shows in Login Items, Privacy & Security and every
	# permission prompt the runner raises (scripts/runner/app-icon.mjs).
	cp "$ROOT/apps/runner/packaging/macos/AppIcon.icns" "$app/Contents/Resources/AppIcon.icns"
	sed "s|@VERSION@|$VERSION|g" "$ROOT/apps/runner/packaging/macos/Info.plist" >"$app/Contents/Info.plist"
	[ "${MACOS_UNSIGNED:-}" != 1 ] || return 0
	if [ -z "$P12_PASSWORD_FILE" ]; then
		P12_PASSWORD_FILE="$(mktemp)"
		trap 'rm -f "$P12_PASSWORD_FILE"' EXIT
		printf '%s' "$MACOS_SIGN_P12_PASSWORD" >"$P12_PASSWORD_FILE"
	fi
	"$RCODESIGN" sign --p12-file "$MACOS_SIGN_P12" --p12-password-file "$P12_PASSWORD_FILE" \
		--code-signature-flags runtime "$app"
	# rcodesign gives up after 600 s, and Apple can hold a team's first
	# submissions "In Progress" far longer (runner-v0.1.13 timed out twice).
	"$RCODESIGN" notary-submit --api-key-file "$MACOS_NOTARY_KEY" --max-wait-seconds 3600 --staple "$app"
}
OUT="$ROOT/dist/runner"
KEYS_VAR="github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/adapters/release.PublicKeys"
COMMIT="$(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || echo unknown)"

rm -rf "$OUT"
mkdir -p "$OUT"

# The standard library's security fixes ship inside every binary, so a release
# is built with the Go version the repository names, whatever this machine has:
# the go command downloads it, or fails.
GOTOOLCHAIN="$(sed -n 's/^toolchain //p' "$ROOT/go.work")"
[ -n "$GOTOOLCHAIN" ] || { echo "error: go.work has no toolchain line to build with" >&2; exit 1; }
export GOTOOLCHAIN

targets=("darwin/arm64" "darwin/amd64" "linux/amd64" "linux/arm64")
for target in "${targets[@]}"; do
	os="${target%/*}"
	arch="${target#*/}"
	stage="$OUT/stage/runner_${VERSION}_${os}_${arch}"
	mkdir -p "$stage"
	echo "==> building $target"
	( cd "$ROOT/apps/runner" && CGO_ENABLED=0 GOOS="$os" GOARCH="$arch" go build -trimpath \
		-ldflags "-s -w -X main.version=${VERSION} -X main.commit=${COMMIT} -X '${KEYS_VAR}=${PUBLIC_KEYS}'" \
		-o "$stage/runner" ./cmd/runner )
	[ "$os" != darwin ] || bundle "$stage/runner" "$stage"
	cp "$ROOT/LICENSE" "$stage/" 2>/dev/null || true
	tar -czf "$OUT/runner_${VERSION}_${os}_${arch}.tar.gz" -C "$OUT/stage" "runner_${VERSION}_${os}_${arch}"
done
rm -rf "$OUT/stage"

( cd "$OUT" && if command -v sha256sum >/dev/null; then sha256sum ./*.tar.gz; else shasum -a 256 ./*.tar.gz; fi ) >"$OUT/SHA256SUMS"

digest() { awk -v f="./$1" '$2 == f { print $1 }' "$OUT/SHA256SUMS"; }
size() { wc -c <"$OUT/$1" | tr -d ' '; }

{
	printf '{"schema":"oppenheimer.release/v1","channel":"%s","version":"%s","releasedAt":"%s","minSupported":"%s","artifacts":{' \
		"$CHANNEL" "$VERSION" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$MIN_SUPPORTED"
	first=1
	for target in "${targets[@]}"; do
		os="${target%/*}"
		arch="${target#*/}"
		file="runner_${VERSION}_${os}_${arch}.tar.gz"
		[ $first -eq 1 ] || printf ','
		first=0
		printf '"%s":{"url":"%s/%s","sha256":"%s","size":%s}' \
			"$target" "$BASE_URL" "$file" "$(digest "$file")" "$(size "$file")"
	done
	printf '}}'
} >"$OUT/$CHANNEL.json"

echo "==> wrote $OUT/$CHANNEL.json"
echo "    sign it offline:  scripts/runner/sign-release.sh $OUT/$CHANNEL.json /path/to/release.key"

# The installer, with the same release keys stamped in, so a first install
# checks the manifest signature against the keys the binaries will trust.
# Its digest is what the console shows beside the install command
# (RUNNER_INSTALL_SHA256), for anyone who reads the script before running it.
sed "s|^RELEASE_PUBLIC_KEYS=\"\"\$|RELEASE_PUBLIC_KEYS=\"$PUBLIC_KEYS\"|" "$ROOT/scripts/runner/install.sh" >"$OUT/install.sh"
if ! grep -q "^RELEASE_PUBLIC_KEYS=\"$PUBLIC_KEYS\"\$" "$OUT/install.sh"; then
	echo "error: could not stamp the release keys into install.sh" >&2
	exit 1
fi
install_digest="$(cd "$OUT" && if command -v sha256sum >/dev/null; then sha256sum install.sh; else shasum -a 256 install.sh; fi | cut -d' ' -f1)"
echo "==> wrote $OUT/install.sh"
echo "    RUNNER_INSTALL_SHA256=$install_digest"
