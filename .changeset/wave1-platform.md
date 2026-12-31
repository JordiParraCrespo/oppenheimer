---
'@oppenheimer/api': patch
'@oppenheimer/backend-core': patch
'@oppenheimer/backend-ddd': patch
'@oppenheimer/backend-email': patch
---

An API token pinned to an organization is revoked when the organization is
deleted, by its owner or with the owner's account. It was already refused
(`TOKEN_003`), but stayed listed as active and counted against the limit.

A new organization's Unassigned project is owed on the outbox, so one whose
creation fails is tried again. A webhook or a bot home over its size limit
answers `GENERIC.PAYLOAD_TOO_LARGE` with its 413, and the logs of readiness,
the capabilities, email jobs, ticket sockets and upstream limits are fixed
messages with what they are about in fields of their own.
