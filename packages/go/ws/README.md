# @oppenheimer/go-ws

What writes to a WebSocket: frames from a source in order, and a keepalive
ping beside them. The runner's control-plane link pumps its outbox through it.

## What it exports

- `Pump(ctx, conn, Source, PumpOptions)` — what writes to a socket: frames
  from a `Source` in its order, and beside them a ping every `PingInterval`
  bounded by `PingTimeout`, which goes out between two frames and whose pong
  no frame waits for. Each write is bounded by `WriteTimeout`. It returns the
  first failure, wrapping `ErrWrite` or `ErrPing` ("write: …", "ping: …"),
  the source's error, or ctx's; a write or ping that fails once ctx is done
  reports ctx's error.
- `Source` — `Next() (Frame, ready, error)`, never blocking: a `Frame`
  (`Binary`, `Data`), or no frame and a channel that closes when there may be
  one.

## How to use it

`apps/runner/internal/link/client.go` gives its outbox a `Next` and runs
`ws.Pump(ctx, conn, source, ws.PumpOptions{…})` for as long as the link is up.

## How to run it

```bash
pnpm --filter @oppenheimer/go-ws test
pnpm --filter @oppenheimer/go-ws lint
```

## Depends on / used by

Depends on `coder/websocket`. Used by `apps/runner`.
