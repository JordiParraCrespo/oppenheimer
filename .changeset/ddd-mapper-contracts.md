---
"@oppenheimer/backend-ddd": minor
---

`PersistenceMapper` (`toPersistence`, `toDomain`, from `./persistence`) and `ResponseMapper` (`toResponse`, from `./domain`) are the two halves of `Mapper`, which now extends both with the same generics, default and methods. `TypeOrmRepositoryBase` asks for a `PersistenceMapper`, so a mapper that answers no client implements a contract of its own instead of `Omit<Mapper, 'toResponse'>`. Types only: no runtime export changes.
