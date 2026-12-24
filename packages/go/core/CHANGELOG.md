# @oppenheimer/go-core

## 0.2.0

### Minor Changes

- 79de832: `filelock`: a lock other processes on the host see, a flock on a named
  file. `Acquire(ctx, path)`, `TryAcquire(path)`, `Held(path)` and
  `Wait(ctx, path)`. The runner's session map and git stores are its first
  users.
- 5d9cb6f: `core/wiretext` measures and cuts text the way a JavaScript schema counts it
  (UTF-16 code units), and `core/batch` splits a list into frame-sized batches.
  The runner's Telegram and WhatsApp contexts used to carry a copy of each.
- 1a7bdb0: A crash or a power cut no longer loses the runner's session list. The list is flushed to disk before it replaces the old one, and a damaged one is set aside as `sessions.json.damaged-<time>` instead of being read as empty and written over. Every other file the runner keeps is written the same way, through the new `atomicfile`; `retry` holds the backoff its reconnects share, and `wiretext.FitBytes` cuts to a byte bound without splitting a character.
- 3bc09dc: The runner stops what it runs in order and waits for it: commands under way are cancelled and finished before the process ends, and an account's WhatsApp device is closed when its link stops, instead of staying connected beside the one the next link opens. If something hangs, the log names it. A task sent to Claude Code cloud no longer fails on a machine where another user ran one first, and no longer deletes the checkout another account's start is using. The new `lifecycle` package in `go-core` holds the order.

## 0.1.1

### Patch Changes

- 5744358: `make -C packages/go lint` passes the module directories one argument at a
  time.

  Unquoted, `$(go list -m -f '{{.Dir}}/...')` splits on the spaces in a checkout
  path, so on a machine whose repo lives under one, golangci-lint was handed
  half a path, reported "directory not found" for every module, and exited with
  `0 issues` — a run that linted nothing and either looked green or failed for a
  reason unrelated to the code. CI's own checkout has no spaces, so only local
  runs saw it.
