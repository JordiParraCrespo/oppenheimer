---
'@oppenheimer/api': patch
'@oppenheimer/backend-core': patch
'@oppenheimer/backend-ddd': patch
'@oppenheimer/backend-email': patch
---

An API token pinned to an organization is revoked when the organization is
deleted, by its owner or with the owner's account. It was already refused
(`TOKEN_003`), but stayed listed as active and counted against the limit. The
tokens of organizations deleted before this release are refused as before, and
stay listed until their owner revokes them.

A new organization's Unassigned project is owed on the outbox, so one whose
creation fails is tried again; it may appear a moment after the organization. A
GitHub or Slack webhook, or a bot's home, over its size limit answers
`GENERIC.PAYLOAD_TOO_LARGE` with its 413, and the logs of readiness, the
capabilities, email jobs, ticket sockets and upstream limits are fixed messages
with what they are about in fields of their own.
