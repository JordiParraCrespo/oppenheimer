# @oppenheimer/go-httpx

The HTTP toolkit every Go adapter builds on: a router over the standard
library mux with a middleware stack, a handler type that returns errors, JSON
helpers, the cross-cutting middleware chain and the server lifecycle. It stays
on `net/http` on purpose. Go 1.22 gave the mux method matching and path
parameters, so handlers remain plain `http.Handler`s testable with `httptest`
and compatible with any third-party middleware.

## What it exports

`router.go`

- `HandlerFunc` — `func(w, r) error`; the router renders the error as a
  problem document, so handlers never write error bodies.
- `Router`: `NewRouter(problems)`, `Use`, `Handle`, `HandleFunc`,
  `Wrap`, `ServeHTTP`. Unmatched routes come back as 404/405 problems through
  the root middleware stack, not as the mux's plain text.
- `Middleware` and `Chain(h, mw...)` (first listed runs outermost).

`middleware.go`

- `RequestID()` (reads and echoes `RequestIDHeader`, `X-Request-Id`),
  `Recover(problems, logger)`, `MaxBytes(limit)`.

`json.go`

- `DecodeJSON(r, v)` rejects unknown fields, trailing data and oversized
  bodies with the right problem; `WriteJSON(w, status, v)`.

`server.go`

- `ServerOptions` and `Serve(ctx, logger, opts, handler, onShutdown...)`:
  listens until the context is cancelled, runs the hooks, then drains for
  `ShutdownTimeout`. No global write timeout, so WebSockets survive.

## How to use it

The runner's local socket, `apps/runner/internal/daemon/socket.go`:

```go
router := httpx.NewRouter(problems)
router.Use(httpx.RequestID(), httpx.Recover(problems, logger), httpx.MaxBytes(1<<20))

router.HandleFunc("GET /v1/host", func(w http.ResponseWriter, r *http.Request) error {
	facts, err := d.Host.Collect(r.Context())
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, facts)
})
```

## How to run it

```bash
pnpm --filter @oppenheimer/go-httpx test    # go test -count=1 ./...
pnpm --filter @oppenheimer/go-httpx lint    # golangci-lint run ./...
pnpm --filter @oppenheimer/go-httpx build   # go build ./...
```

## Dependencies

Imports `@oppenheimer/go-core` (`core/problem`). Used by `apps/runner`.
