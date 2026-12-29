# @oppenheimer/go-core

The bottom of the Go toolkit: the things every other module and every
Go service need before anything else exists. `problem` produces RFC 7807
documents that mirror the NestJS API's field for field, so one client parser
covers both stacks; `logging` builds the process-wide `slog` logger. Nothing
here knows about HTTP routing, credentials or a database; the module imports
only the standard library.

## What it exports

`problem/problem.go`

- `Error` — the one error type use cases return when they know how a failure
  should be reported; `WithDetail`, `WithCause`, `WithInvalidParams` return
  copies, so a catalog value is never mutated.
- `New(code, status, title)` declares a catalog entry; `Status(status)` is a
  bare `about:blank` problem.
- The shared catalog: `ErrValidation`, `ErrUnauthorized`, `ErrForbidden`,
  `ErrNotFound`, `ErrConflict`, `ErrPayloadSize`, `ErrInternal`
  (`RUNNER_001`–`RUNNER_006`, `RUNNER_500`).
- `Writer` renders any error as `application/problem+json` (`Write`), logging
  5xx at error and the rest at debug; `From` picks the problem for an error.
- `WithCorrelationID` / `CorrelationID` carry the request id on a context
  without importing `httpx`; `TypeFor` builds the `type` URI; `Details` and
  `InvalidParam` are the wire shapes; `ContentType`, `DefaultType`,
  `DefaultTypeBaseURL`.

`logging/logging.go`

- `New(w, Options)` — JSON or text handler at the given level, stamped with
  `service` and `version`.
- `Rotating(stream, path, Rotation)` (darwin, linux): `stream` as a writer
  that keeps `path` under a size and a few older files beside it, for a
  process whose service manager appends to a file and never rotates it. A
  stream that is not that file is left as it is.

`crash/crash.go`

- `Record(dir)` has the Go runtime write a crash of this process to `dir`,
  and returns the one that ended the last process, once. `Kept(dir)` lists the
  five kept. A process killed from outside leaves nothing.
- `Go(doing, job)` runs a job on a goroutine whose panic ends the job and not
  the process, logged with its stack. `GoOr` also tells whoever waits on the
  job, `GoIn` runs it in a `sync.WaitGroup`, and `Keep` starts a loop again
  after a panic, later each time. `Contain` runs a job here and returns its
  panic; `Try` does for a job that also returns an error.

`filelock/filelock.go` (darwin, linux)

- A lock other processes on the host see: a flock on a named file, which
  the kernel drops when its holder dies. `Acquire(ctx, path)` waits for it
  until ctx ends, `TryAcquire(path)` takes it only when free, `Held(path)`
  and `Wait(ctx, path)` look without keeping it. The runner's daemon and
  its CLI share the session map and the git stores through it.

`wiretext/wiretext.go`

- Text measured and cut the way a JavaScript schema on the other end counts
  it, in UTF-16 code units: `Len`, `Fit(s, n)` (never splits a character),
  `Cut(text, max, mark)` (replaces invalid UTF-8, ends a cut text with mark).
  `FitBytes(s, n)` is `Fit` for a bound counted in bytes.

`atomicfile/atomicfile.go`

- `Write(path, data, mode)` replaces a file whole: a temporary file beside
  it, flushed to disk, then renamed over it. A power cut leaves the old
  content or the new one. `WriteUnflushed` skips the flush, only for a live
  status that is rewritten within seconds and worth nothing after a reboot, or
  a copy that is made again from files that are flushed. `SetAside(path)` moves
  a file that could not be read to `<path>.damaged-<time>`.

`retry/retry.go`

- `Backoff{Steps, Jitter}`: `Next()` is the wait after one more failure,
  climbing `Steps` and staying on the last; `Reset()` starts over.
  `Doubling(first, last)` builds the steps. `Wait(ctx, d)` waits, or returns
  ctx's error as soon as it ends.

`lifecycle/lifecycle.go`

- `New(logger, budget)` is a group of `Part{Name, Start, Run, Stop,
  Critical}`. `Run(ctx)` starts them in the order added and, once ctx or a
  critical part ends, stops them in reverse, each after the one before it has
  stopped. The whole stop has one budget; a part that outlasts it is named in
  the error.

`batch/batch.go`

- `Split(items, maxCount, maxBytes, size)`: in order, at most maxCount per
  batch and maxBytes by `size`; an item over the bound goes alone.

## How to use it

A bounded context declares its errors once and returns them with detail; the
router renders them (from `apps/runner/internal/updates/domain/errors.go` and
the local socket):

```go
var ErrBlocked = problem.New("UPD_004", http.StatusConflict, "This host will not take that update")

return ErrBlocked.WithDetail("pinned to %s", pin)
```

```go
logger := logging.New(out, logging.Options{Level: "info", Format: "text", Service: "runner", Version: version})
problems := &problem.Writer{TypeBaseURL: errorTypeBaseURL, Logger: logger}
```

## How to run it

```bash
pnpm --filter @oppenheimer/go-core test    # go test -count=1 ./...
pnpm --filter @oppenheimer/go-core lint    # golangci-lint run ./...
pnpm --filter @oppenheimer/go-core build   # go build ./...
```

## Dependencies

Depends on nothing but the standard library. Imported by every other
`packages/go` module except `config`, `postgres` and `selfupdate`, and by every
layer of `apps/runner` (`domain` may import `core/problem` and nothing else
from the toolkit).
