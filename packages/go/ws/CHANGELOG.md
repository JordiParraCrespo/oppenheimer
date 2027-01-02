# @oppenheimer/go-ws

## 0.3.0

### Minor Changes

- 4f5a4df: `runner serve` is gone, with its container image and the `runner` service of the production compose file. It was the HTTP service the runner's starter template came with, and nothing in Oppenheimer called it. A host's runner is `runner run`, which opens no port. If you ran that container, remove it: `docker compose up -d --remove-orphans`.

### Patch Changes

- d61b3d1: The runner stops holding everything up for one slow thing. Terminal output
  keeps flowing while a ping waits for its pong, a parent that ends with stuck
  children no longer freezes the state of the other sessions, sessions are looked
  at as soon as the runner starts instead of ten seconds later, the host's tools
  are asked for their versions side by side, and an open Claude Code chat no
  longer lists every project folder three times a second.

## 0.2.0

### Minor Changes

- da32bb1: One exec helper and one WebSocket writer pump for the Go services.

  - `@oppenheimer/go-execx` (new): `execx.Run(ctx, Spec{Name, Args, Dir, Env,
Timeout, KillGroup, WaitDelay, Output})` runs a command to completion,
    returns its output on failure too, reports `TimedOut` / `Canceled`, kills
    the process group on cancel when asked, and bounds the wait for output a
    child left open (`DefaultWaitDelay`, 5 s).
  - `@oppenheimer/go-ws`: `Pump` / `PumpChan` are the one writer for a socket,
    with pings between frames on a busy one; the hub's connections use
    `PumpChan`. Validation replies use `problem.ErrValidation.Code` rather than
    a copy of `RUNNER_001` (same value on the wire).
  - `@oppenheimer/runner`: tmux, git, systemd, launchd, the host probes and the
    staged binary's selfcheck run through `execx` with unchanged timeouts,
    output and error text; every one of them now stops waiting for output a
    leftover child holds open. The control-plane link writes through `ws.Pump`.

### Patch Changes

- 0252e50: `Pump` and `PumpChan` return the context's error when the context ends during a write or a ping, and a pump whose source always has a frame stops as soon as its context ends.
