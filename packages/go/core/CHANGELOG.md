# @oppenheimer/go-core

## 0.2.0

### Minor Changes

- 896dfcd: A bug in one of the runner's background jobs ends that job, or the one terminal or link it served, instead of the whole runner. A runner that is stuck, while starting or with no link to the control plane, ends itself after five minutes so the service manager starts it again, and says so in the next start's log and in `runner doctor`.
- 79de832: `filelock`: a lock other processes on the host see, a flock on a named
  file. `Acquire(ctx, path)`, `TryAcquire(path)`, `Held(path)` and
  `Wait(ctx, path)`. The runner's session map and git stores are its first
  users.
- 5d9cb6f: `core/wiretext` measures and cuts text the way a JavaScript schema counts it
  (UTF-16 code units), and `core/batch` splits a list into frame-sized batches.
  The runner's Telegram and WhatsApp contexts used to carry a copy of each.
- 1a7bdb0: A crash or a power cut no longer loses the runner's session list. The list is flushed to disk before it replaces the old one, and a damaged one is set aside as `sessions.json.damaged-<time>` instead of being read as empty and written over. Every other file the runner keeps is written the same way, through the new `atomicfile`; `retry` holds the backoff its reconnects share, and `wiretext.FitBytes` cuts to a byte bound without splitting a character.
- 4f5a4df: `runner serve` is gone, with its container image and the `runner` service of the production compose file. It was the HTTP service the runner's starter template came with, and nothing in Oppenheimer called it. A host's runner is `runner run`, which opens no port. If you ran that container, remove it: `docker compose up -d --remove-orphans`.
- 3bc09dc: The runner stops what it runs in order and waits for it: commands under way are cancelled and finished before the process ends, and an account's WhatsApp device is closed when its link stops, instead of staying connected beside the one the next link opens. If something hangs, the log names it. A task sent to Claude Code cloud no longer fails on a machine where another user ran one first, and no longer deletes the checkout another account's start is using. The new `lifecycle` package in `go-core` holds the order.
- 2dbbd7d: The runner's log says how each command from the console ended and how long it
  took. A bug met by one command fails that command instead of stopping the whole
  runner. When the runner does crash, what happened is kept in
  `~/.oppenheimer/log/crash-<time>.txt`, and its logs no longer grow without end:
  three files of 10 MB each.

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
