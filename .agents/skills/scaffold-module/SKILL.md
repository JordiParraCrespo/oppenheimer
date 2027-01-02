---
name: scaffold-module
description: Scaffold a new Domain-Driven Hexagon module in the Oppenheimer NestJS API (apps/api). Use when the user asks to create a new API module, feature, resource, or endpoint group in apps/api, or mentions adding a domain/aggregate to the backend. Generates a skeleton that satisfies the module contract (`pnpm check:api-structure`), the dependency-cruiser boundary rules and the practices (`pnpm check:practices`).
---

# Scaffold an API module (Domain-Driven Hexagon)

Generate a module under `apps/api/src/<module>/` that satisfies the **module
contract** in `apps/api/ARCHITECTURE.md`. Three checks hold it, and a scaffold
that does not pass them all is not done:

```bash
pnpm check:api-structure                # where a file may live, what it may be called
pnpm --filter @oppenheimer/api arch     # what it is then allowed to import
pnpm check:practices                    # how the code in it is written, as far as a script can see
```

`references/templates.md` is a whole module, `bookmarks`, written file by file
and run through all three and the compiler: a paginated read the module
owns, a tenant-scoped repository port and its adapter, a command, and mappers
that only translate. Start from it. In the codebase, `users/` is the
reference for a non-tenant aggregate, `projects/` and `hosts/` for tenant-scoped
ones. A module that wraps an external system it does not own (Better Auth,
here) follows the same contract with a port and gateway in `infrastructure/`:
`admin/` is the small example, `profile/` and `organizations/` the larger ones.

## Before generating

Ask for / infer:

1. **Module name** and, if there is one, the **aggregate** name. A part of a module
   too large to read goes in the `modules/` of that one, is generated alike, and
   goes by its path (`<module>/modules/<part>`) in `module-graph.json`.
2. The **aggregate fields** and their types (which become `<Name>Props`).
3. The **use cases**: which are commands (writes) and which are queries (reads).
   One use case is one directory — name each after what it does, verb first.
4. **Who owns the rows.** A workspace (tenant-scoped: an `AccessScope` on every
   read, a `*.resource.ts`), a person, or nobody in particular (non-tenant:
   `RepositoryPort`). The table design is `/design-database`.
5. Whether a Zod schema already exists in `@oppenheimer/shared` (reuse it for request
   DTOs; do not duplicate types in the app).
6. **Whether the app owns the data.** If the records live in an external system
   (Better Auth, Stripe, another service), there is no aggregate to write — see
   "A module that owns no aggregate" below. The contract still applies.

## The contract

**Do not work from a copy of it.** The closed set of layer directories and the
file names each admits live in `apps/api/ARCHITECTURE.md`, and
`pnpm check:api-structure` (its `LAYERS` table, in
`scripts/checks/api/structure/layout.mjs`) is that table executable. Read the page, generate, then run the three
checks — they will name anything the skeleton got wrong, in the words the
contract uses.

Three things the generator gets wrong most often:

- **Never create an empty directory** to look complete. A directory appears
  when it has something to hold.
- **Never generate a `services/` directory, a root-level `*.service.ts`, or a
  `*.controller.ts` outside a slice.** When something feels like a service,
  decide what it is:

  | It…                                     | goes in                                           |
  | --------------------------------------- | ------------------------------------------------- |
  | decides from the domain alone            | `domain/<name>.policy.ts` / `.factory.ts`         |
  | calls out of the process                 | `infrastructure/<name>.port.ts` + an adapter      |
  | is what a route does                     | `commands/<use-case>/` or `queries/<use-case>/`   |
  | needs ports but no route reaches it      | `application/<name>.{factory,policy,resolver}.ts` |

- **Every file in a slice is named after the slice**, and the command handler
  is `<use-case>.command-handler.ts` — matching `<use-case>.query-handler.ts`.

## When a subdirectory is legal

Only these nest, and each only once it holds a file the row admits. Anything
else under a layer fails `layer-dir-not-admitted`, inside a slice
`slice-not-flat`, one level too deep `layer-too-deep`, and an empty one
`empty-directory`.

| Under                   | May nest                                   | Holding                                                   |
| ----------------------- | ------------------------------------------ | --------------------------------------------------------- |
| the module root         | the layer directories, `__tests__/` and `modules/` | the root itself holds only `*.module.ts`, `*.di-tokens.ts`, `*.resource.ts` |
| `modules/`              | one directory per smaller module           | a whole module each, with no `modules/` of its own; no loose file in `modules/` |
| `commands/`, `queries/` | one directory per use case, kebab-case     | the slice's files; no loose file in `commands/` or `queries/` |
| a use-case slice        | `__tests__/` only                          | `*.spec.ts`                                               |
| `domain/`               | `value-objects/`, `events/`, `prompts/`, `__tests__/`, and capability folders (below) | `*.value-object.ts`, `*.domain-event.ts`, `*.md` + `prompts.gen.ts`, `*.spec.ts`; a capability folder holds what `domain/` itself holds, `*.data.ts` (a table of facts, no rule in it) included |
| `domain/prompts/`       | one level of folders                       | `*.md`, named for where the words are sent                |
| `database/`             | `migrations/`, `__tests__/`                | `<13-digit timestamp>-<Name>.ts`, `*.spec.ts`             |
| `application/`          | `event-handlers/`, `__tests__/`, and capability folders (below) | `*.domain-event-handler.ts`, `*.spec.ts`; a capability folder holds what `application/` itself holds |
| `infrastructure/`, `guards/`, `decorators/`, `interceptors/`, `probes/` | `__tests__/` only | `*.spec.ts` |
| the module's `__tests__/` | nothing                                  | `*.spec.ts`, `*.spec-support.ts`                          |
| `dtos/`                 | nothing                                    | `*.response.dto.ts`                                       |

**Capability folders.** A new module starts flat. Once a flat list no longer says
what is in it, `domain/` and `application/` may sort their files into folders named
for a capability, in kebab-case and one level deep (`bots-chat/domain/approvals/`).
The same capability has the same name in both layers. Specs, `events/`,
`event-handlers/` and `prompts/` stay where they are, and a capability cannot take
one of those names.

Every other nested directory is one level deep and nests nothing
(`domain/value-objects/<x>/` fails). There are no barrels: an `index.ts`
anywhere in a module fails.

The checker does not yet hold a slice's `__tests__/` to the rest of the
rule: an empty one, or a folder inside one, passes. The rule is the same
there; do not lean on the check to catch it.

## Layer rules (the Stop hook + CI enforce these)

- `domain/` imports **only** `@oppenheimer/backend-ddd/domain` (a cursor policy also
  `@oppenheimer/backend-ddd/paging`; the package root for types alone, because it
  loads TypeORM), `@oppenheimer/backend-authz` and `@oppenheimer/shared`, plus
  another module's `domain/` and the part of node core that does no input or output,
  which the import rule `domain-does-no-io` lists (`node:crypto`, `node:util` and a
  few more). No `@nestjs/*`, no `typeorm`, no `oxide.ts`, no `express`.
- Handlers and guards inject the **port** via its DI token — never a `*.repository.ts`,
  `*.adapter.ts` or `*.gateway.ts`. Every adapter you generate gets a
  `*.port.ts` and a token beside it; a class registered directly in the module
  is the mistake this contract exists to stop.
- Only `database/` references the `*.orm-entity.ts`, and only `database/` and
  `infrastructure/` name TypeORM or run a statement. A port hands out the domain
  entity, or a record that it declares itself. A use case hands the `manager` of its
  transaction on to its ports, and runs nothing on it.
- A command, a query and their handlers name no controller, request DTO, guard,
  decorator or interceptor and nothing of Express, not even with `import type`.
  Neither does `application/`, which names no response DTO and imports no handler
  either. `database/` and `infrastructure/` import no handler, and name no controller
  or request DTO either.
- A controller dispatches on the bus and maps; it calls no handler, injects no port and
  never touches `database/`.
- No imports between sibling slices — coordinate via the bus or events.
  Dispatching another slice's `*.command.ts` / `*.query.ts` is fine.
- Another module's internals are off limits: what it publishes is its
  `domain/`, `dtos/`, ports, DI tokens, bus messages, inbound adapters, resources
  and ORM entities. An import from another module (other than the `auth` and
  `authz` kernels) is an edge in `apps/api/module-graph.json`. No module imports a
  file at the root of `src/`.
- **Caps:** a controller is 110 lines, a handler 120, a mapper 300.

## The four pieces, as the checks hold them

`references/templates.md` has each in full.

- **A paginated read the module owns.** The list is a method on the module's
  own repository port, bounded by its arguments (`findPage(scope, { page,
  limit })` answering `Paginated<Entity>`); the base port has no list. The
  request DTO extends `paginationSchema`, the handler only asks the port, and
  the controller answers a DTO over a `pageSchema` whose `meta` comes
  from `toPageMeta`. The order ends on the id so pages walk a total order. A
  `@Get` that answers a bare array fails `list-route-unbounded` unless a
  `// Bounded: <why>` line among its decorators names what keeps it small.
- **The repository port and adapter.** `database/<module>.repository.port.ts`
  and `database/<module>.repository.ts`. Non-tenant: the port extends
  `RepositoryPort<Entity>` and the adapter `TypeOrmRepositoryBase`.
  Tenant-scoped: every read takes an `AccessScope`, the port does not
  extend `RepositoryPort`, and the adapter extends `ScopedRepositoryBase` with
  the module's `*.resource.ts`. Finders answer `Option<T>`. An existing
  aggregate is written at the version it was loaded at (`writeVersioned` /
  `saveVersioned`, `VersionedAggregateRoot`), on the transaction that stages
  its events.
- **A command.** `<use-case>.command.ts` extends `CommandBase`; the handler
  loads through the port, calls a domain method, saves through the port and
  answers the id (`AggregateID`, or its own type where it has one: `BotId`). The controller reads the result back with a
  query and maps it.
- **Mappers limited to translation, each in the layer it serves.**
  `database/<module>.mapper.ts` (`implements PersistenceMapper<Entity,
  OrmEntity>`: `toPersistence`, `toDomain`), and
  `dtos/<module>-response.mapper.ts` (`implements ResponseMapper<Entity,
  ResponseDto>`: `toResponse`, the page envelope), the one place a response DTO
  is built (`response-dto-outside-mapper`). What a vendor answers is read by an
  `infrastructure/*.mapper.ts`. None is at the module root
  (`mapper-at-module-root`); none imports a domain
  event (`mapper-imports-domain-event`); a rule, a default or a cursor codec is
  `domain/`. One mapper per aggregate: a `*.mappers.ts` fails.

## Files to generate

```
<module>/
├── domain/
│   ├── <module>.entity.ts             # extends VersionedAggregateRoot<Props> by default (AggregateRoot when one writer only); static create(); domain methods; validate()
│   ├── value-objects/                 # only if the aggregate needs them
│   ├── events/<event>.domain-event.ts # extends DomainEvent; raised via addEvent() with a reason
│   └── <module>.errors.ts             # AppError catalog: { code: '<MOD>_001', message, httpStatus }
├── database/
│   ├── <module>.orm-entity.ts         # @Entity TypeORM persistence model; dates are TIMESTAMP_COLUMN_TYPE
│   ├── <module>.mapper.ts             # implements PersistenceMapper<Entity, OrmEntity>; translation only
│   ├── <module>.repository.port.ts    # non-tenant: extends RepositoryPort<Entity>; tenant: every read takes an AccessScope. Finds return Option<T>; a list is declared here, bounded
│   ├── <module>.repository.ts         # @Injectable adapter: extends TypeOrmRepositoryBase (non-tenant) or ScopedRepositoryBase (tenant); multi-statement writes use outbox.transaction
│   └── migrations/                    # pnpm migration:new <module> <PascalName>
├── commands/<use-case>/
│   ├── <use-case>.command.ts          # extends CommandBase
│   ├── <use-case>.command-handler.ts  # @CommandHandler; returns the id
│   ├── <use-case>.http.controller.ts  # dispatches via CommandBus, reads back via QueryBus; Swagger + guards + @Version('1')
│   └── <use-case>.request.dto.ts      # createZodDto(schema from @oppenheimer/shared)
├── queries/<use-case>/
│   ├── <use-case>.query.ts            # extends QueryBase
│   ├── <use-case>.query-handler.ts    # @QueryHandler; asks the port
│   ├── <use-case>.http.controller.ts
│   └── <use-case>.request.dto.ts      # a list's extends paginationSchema
├── application/
│   ├── <module>-errors.factory.ts     # namedCatalogErrors: the classes this module throws, never a plain AppError of its own catalog
│   └── event-handlers/                # <event>.domain-event-handler.ts (only if there are any)
├── dtos/
│   ├── <module>.response.dto.ts       # createZodDto(schema from @oppenheimer/api-contracts/<module>), a page's too; never expose sensitive data
│   └── <module>-response.mapper.ts    # implements ResponseMapper<Entity, ResponseDto>; translation only
├── <module>.resource.ts               # tenant-scoped only: defineResource({ subject, keys, scopes, … }), registered by the module
├── <module>.di-tokens.ts              # export const <MODULE>_REPOSITORY = Symbol('<MODULE>_REPOSITORY')
└── <module>.module.ts                 # CqrsModule + TypeOrmModule.forFeature([OrmEntity]) (+ AuthzKernelModule.forFeature([Resource]) when tenant-scoped); register handlers; bind the port
```

Every file inside a slice is named after the slice: `commands/update-user/`
holds `update-user.command.ts`, not `command.ts`. A message and its handler
come as a pair. A slice with only a controller is one that dispatches another
slice's message — that is the only way to have a controller without a handler.
A slice with a handler and no controller is one the bus reaches (a command's
read-back query).

The controller's class name is the operation's name in the OpenAPI document
and the console client's function (`FindThingsHttpController` → `findThings`,
by the factory in `apps/api/src/openapi-document.ts`), so it is unique across
the API: `generate:openapi` refuses two handlers on one name. Never write an
`operationId` by hand.

## A module that owns no aggregate

When an external system owns the records, skip `domain/` and `database/`
entirely — do **not** invent an aggregate that mirrors someone else's table,
and do not leave empty directories behind. Generate instead:

```
<module>/
├── infrastructure/
│   ├── <module>-gateway.port.ts       # what the application needs, in its own words
│   └── <external>-<module>.gateway.ts # @Injectable adapter implementing the port
├── commands/<use-case>/ …             # one slice per operation, as above
├── queries/<use-case>/ …
├── dtos/
│   ├── <module>.response.dto.ts
│   └── <module>-response.mapper.ts    # normalizes what the gateway answers into the DTO
├── <module>.di-tokens.ts              # <MODULE>_GATEWAY = Symbol('<MODULE>_GATEWAY')
└── <module>.module.ts                 # binds { provide: <MODULE>_GATEWAY, useClass: … }
```

Handlers inject the **port**, never the gateway. Not owning the data is a
reason to have a port, not a reason to skip the contract.

## Module wiring template

```typescript
@Module({
  imports: [
    CqrsModule,
    TypeOrmModule.forFeature([<Module>OrmEntity]),
    AuthzKernelModule.forFeature([<Module>Resource]), // tenant-scoped only
  ],
  controllers: [/* static routes (e.g. me) before parameterized (:id) */],
  providers: [
    ...commandHandlers, ...queryHandlers, ...eventHandlers,
    <Module>Mapper, <Module>ResponseMapper,
    { provide: <MODULE>_REPOSITORY, useClass: <Module>Repository },
  ],
  exports: [/* what another module injects: its ports by their tokens */],
})
export class <Module>Module {}
```

Then register `<Module>Module` in `apps/api/src/app.module.ts`. A new ORM
entity needs nothing more than its module's `TypeOrmModule.forFeature`: the
TypeORM CLI and the seed find it by its path, `database/*.orm-entity.ts`.

## After scaffolding

1. Fill in real domain logic and invariants (`validate()`).
2. Every route needs `@ApiOperation`/`@ApiResponse`/`@ApiTags`, `@Version('1')`,
   a `@CheckPolicies` (or `@NoPolicy('reason')`) and `@RequireScopes`. A new
   scope is a group in `packages/shared/src/scopes/<module>.scopes.ts`, listed in
   `catalog.ts` beside it, and every route is a row in
   `apps/api/src/__tests__/route-scopes.inventory.json` (`scopes-and-credentials.md`).
3. A new error code needs its catalog entry, an `@ApiProblemResponse`, a row in
   `apps/docs/docs/errors.md` and a message in every locale.
4. If endpoints changed: `pnpm generate:api-client`.
5. Add a changeset: `pnpm changeset`.
6. Verify: `pnpm check:api-structure`, `pnpm --filter @oppenheimer/api arch`,
   `pnpm check:practices`, `pnpm --filter @oppenheimer/api lint`,
   `pnpm --filter @oppenheimer/api test`.
