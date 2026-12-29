#!/usr/bin/env bash
# Stop hook: enforce the architecture boundaries and the practices before a task
# ends, and block the stop with the violations so they get fixed in-loop. What
# it checks, and how, is `arch-check.mjs` beside it.
#
# `stop_hook_active` is no reason to let the stop through. A reply from the
# console arrives as the block of a Stop hook, so the turn that answers it has
# the flag too, and nothing would be checked in it. A turn still comes to its
# end, because the check says each failure once.
set -uo pipefail
input=$(cat)

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd) || exit 0
repo_root=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0
cd "$repo_root" || exit 0
node "$here/arch-check.mjs" --stop <<<"$input" 2>/dev/null ||
  echo '{"systemMessage":"The architecture and practices check broke, so what it looks at was not checked. Run `node .agents/hooks/arch-check.mjs` to see why."}'
exit 0
