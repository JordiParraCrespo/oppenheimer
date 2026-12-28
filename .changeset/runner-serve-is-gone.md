---
"@oppenheimer/runner": minor
"@oppenheimer/go-core": minor
"@oppenheimer/go-httpx": minor
"@oppenheimer/go-ws": minor
---

`runner serve` is gone, with its container image and the `runner` service of the production compose file. It was the HTTP service the runner's starter template came with, and nothing in Oppenheimer called it. A host's runner is `runner run`, which opens no port. If you ran that container, remove it: `docker compose up -d --remove-orphans`.
