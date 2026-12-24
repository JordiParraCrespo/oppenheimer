---
"@oppenheimer/backend-ddd": minor
---

Two more entrypoints beside the root: `@oppenheimer/backend-ddd/domain` (the
entity, aggregate, value-object, event, command and query bases, the
exceptions, the ports and `RequestContextService`), which loads no package but
Node's own, and `@oppenheimer/backend-ddd/persistence` (the TypeORM repository
base, versioned writes, the outbox and paging). The root still exports every
name it did, as the same binding, so nothing that imports it changes.
