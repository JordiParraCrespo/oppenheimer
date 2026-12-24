# @oppenheimer/go-postgres

## 0.1.1

### Patch Changes

- b249365: The runner no longer links libraries with known security holes (`pion/dtls`,
  `golang.org/x/net`, `pgx`), and its releases are built with the Go version the
  repository names, 1.26.12, instead of 1.26.0.
- 3bc09dc: The runner stops what it runs in order and waits for it: commands under way are cancelled and finished before the process ends, and an account's WhatsApp device is closed when its link stops, instead of staying connected beside the one the next link opens. If something hangs, the log names it. A task sent to Claude Code cloud no longer fails on a machine where another user ran one first, and no longer deletes the checkout another account's start is using. The new `lifecycle` package in `go-core` holds the order.
