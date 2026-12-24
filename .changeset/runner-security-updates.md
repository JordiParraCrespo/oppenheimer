---
"@oppenheimer/runner": patch
"@oppenheimer/go-postgres": patch
---

The runner no longer links libraries with known security holes (`pion/dtls`,
`golang.org/x/net`, `pgx`), and its releases are built with the Go version the
repository names, 1.26.12, instead of 1.26.0.
