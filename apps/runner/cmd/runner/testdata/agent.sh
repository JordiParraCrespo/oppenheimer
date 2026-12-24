#!/bin/sh
# A stand-in for Claude Code. It does what it is told by the first word of its
# task or of a line typed into it, drawing a screen and reporting its state
# (OSC 7501) as the real one does. Each start's arguments go to $HOME/agent.log,
# and each line typed into it to $HOME/heard.log, after its session's id.
say() { printf '\033]7501;state=%s\033\\' "$1"; shift; printf '%s\n' "$*"; }
act() {
	case $1 in
	ask*) say blocked:kind=permission "Do you want to proceed? (${1#ask })" ;;
	yes*) say working "Working"; sleep 1; say done "Finished after a yes" ;;
	*) say idle "Ready" ;;
	esac
}

[ "$1" = --version ] && { echo "2.1.300 (Claude Code)"; exit 0; }
printf '%s\n' "$*" >> "$HOME/agent.log"
for task; do :; done
act "$task"
while read -r line; do
	printf '%s %s\n' "$OPPENHEIMER_SESSION" "$line" >> "$HOME/heard.log"
	act "$line"
done
