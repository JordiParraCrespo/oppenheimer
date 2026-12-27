---
"@oppenheimer/runner": minor
---

The runner's command line refuses what it does not understand instead of
ignoring it: `runner install stray --print` used to install, and now says the
argument is unexpected and exits 2. `--help` on any command prints that
command's usage and flags and exits 0, as does `runner help <command>`, and a
mistyped command gets three lines rather than the whole help.
