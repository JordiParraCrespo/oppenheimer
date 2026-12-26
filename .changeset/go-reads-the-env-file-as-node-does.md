---
"@oppenheimer/go-config": patch
"@oppenheimer/runner": patch
---

The Go services read the root `.env` as the API does: a comment after a quoted value, `#` inside a bare one, backticks and values over several lines.
