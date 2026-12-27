---
"@oppenheimer/runner": patch
"@oppenheimer/go-selfupdate": patch
---

An update that fails is recovered from. A release that was rolled back is not
installed again until a newer one appears or a person asks for it. A release
that crashes early in its start is rolled back too, and an ordinary restart in
the first five minutes no longer counts as a crash. An update waits for
working sessions and attached terminals, and a runner the control plane refuses
as too old updates at once. A new version is flushed to disk before it is
linked.
