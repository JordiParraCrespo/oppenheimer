# @oppenheimer/go-httpx

## 0.2.0

### Minor Changes

- 4f5a4df: `runner serve` is gone, with its container image and the `runner` service of the production compose file. It was the HTTP service the runner's starter template came with, and nothing in Oppenheimer called it. A host's runner is `runner run`, which opens no port. If you ran that container, remove it: `docker compose up -d --remove-orphans`.

## 0.1.1

### Patch Changes

- ab7c65d: `TestServeAcceptsAProvidedListener` builds its socket in a short temp directory.

  `t.TempDir()` names the directory after the test, and a Unix socket path is
  capped at 104 bytes on macOS (108 on Linux). This test's path came to 108, so
  `net.Listen` failed with a bare `bind: invalid argument` on macOS while CI, on
  a shorter TMPDIR, stayed green.
