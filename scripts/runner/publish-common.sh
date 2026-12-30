# shellcheck shell=bash
# What publishing the runner and the desktop app from the machine with the
# offline key has in common. Sourced by scripts/{runner,desktop}/publish-dev.sh.

SIGN="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/sign-release.sh"

die() {
	echo "error: $*" >&2
	exit 1
}

# check_manifest <dir> <version> <channel>: <dir>/<channel>.json is that release's.
check_manifest() {
	jq -e --arg v "$2" --arg c "$3" '.version == $v and .channel == $c' "$1/$3.json" >/dev/null ||
		die "$3.json is not the $3 manifest of $2"
}

# sign_manifest <manifest> <release key> <keys the build trusts>: a release
# signed by a key its own build does not trust installs, then never updates.
sign_manifest() {
	local manifest="$1" key="$2" trusted="$3" public
	public="$("$SIGN" --pubkey "$key" | tr -d '\n')"
	case " $trusted " in
	*" $public "*) ;;
	*) die "this release was built with RELEASE_PUBLIC_KEYS=\"$trusted\", which does not include $key's public key ($public)" ;;
	esac
	"$SIGN" "$manifest" "$key"
	"$SIGN" --verify "$manifest" "$manifest.sig" "$trusted" || die "the signature just made does not verify"
}

# send_release <dir> <server> <oppctl command...>: stream the directory's files
# as a tar into oppctl on the server. COPYFILE_DISABLE keeps macOS's tar from
# adding AppleDouble entries, which the server refuses as files no manifest names.
send_release() {
	local dir="$1" server="$2"
	shift 2
	(cd "$dir" && COPYFILE_DISABLE=1 tar -cf - -- *) | ssh "admin@$server" sudo -u deploy oppctl "$@" -
}
