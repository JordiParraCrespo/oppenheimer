---
"@oppenheimer/frontend-core": minor
"@oppenheimer/frontend-consumer": patch
---

`@oppenheimer/frontend-core/kernel` is the kernel without its React bindings: the container, the tokens, the services, `callApi` and `AppError`, loading with neither React nor React Query installed. The package root is that entry plus `/react`, unchanged and sharing the same instances. `@oppenheimer/frontend-consumer`'s root now imports the kernel through it, so it loads without React too.
