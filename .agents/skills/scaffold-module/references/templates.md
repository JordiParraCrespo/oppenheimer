# Worked example: `bookmarks`

A workspace-owned aggregate, cut to the module contract. Every file below was
written into a disposable tree and run through `ApiStructure` (no
problems), then dropped into `apps/api/src/` for `pnpm check:api-structure`,
`pnpm --filter @oppenheimer/api arch` and `tsc --noEmit`. The only compile
error was the one a real module fixes in `packages/shared`: `bookmarks:read`
and `bookmarks:write` are not in the scope catalog, and `renameBookmarkSchema`
has to be written there. `scripts/practices/samples.test.mjs` runs the
practices over them all. Replace the names; keep the shape.

It shows the four pieces the generator most often gets wrong:

- a **paginated read the module owns**: the list is declared on the module's
  own repository port, bounded by `page` and `limit`, read through the
  request's `AccessScope`, and answered as a `pageSchema` with
  `meta.total`;
- a **repository port and its adapter**: tenant-scoped, so the port does not
  extend `RepositoryPort` and the adapter extends `ScopedRepositoryBase`; the
  write is versioned;
- a **command** that answers only the id, with the controller reading the
  result back through a query;
- two **mappers limited to translation**, each in the layer it serves: rows ↔
  domain in `database/`, the answer and its page envelope in `dtos/`. No rule,
  no domain event, no default the domain decides.

```
bookmarks/
├── bookmarks.module.ts
├── bookmarks.di-tokens.ts
├── bookmarks.resource.ts
├── domain/
│   ├── bookmark.entity.ts
│   ├── bookmarks.errors.ts
│   └── events/bookmark-renamed.domain-event.ts
├── application/
│   └── bookmark-errors.factory.ts
├── database/
│   ├── bookmark.mapper.ts
│   ├── bookmark.orm-entity.ts
│   ├── bookmark.repository.port.ts
│   └── bookmark.repository.ts
├── commands/rename-bookmark/
│   ├── __tests__/rename-bookmark.command-handler.spec.ts
│   ├── rename-bookmark.command.ts
│   ├── rename-bookmark.command-handler.ts
│   ├── rename-bookmark.http.controller.ts
│   └── rename-bookmark.request.dto.ts
├── queries/find-bookmarks/
│   ├── find-bookmarks.query.ts
│   ├── find-bookmarks.query-handler.ts
│   ├── find-bookmarks.http.controller.ts
│   └── find-bookmarks.request.dto.ts
├── queries/find-bookmark/            # no controller: the rename's read-back
│   ├── find-bookmark.query.ts
│   └── find-bookmark.query-handler.ts
├── dtos/
│   ├── bookmark.response.dto.ts
│   └── bookmark-response.mapper.ts
└── __tests__/
    ├── bookmark.entity.spec.ts
    └── bookmarks-ports.spec-support.ts   # the port's fake, for every handler's spec
```

Not shown, because they are not the module's code: the migration
(`pnpm migration:new bookmarks CreateBookmark`, designed with
`/design-database`), the `bookmarks` group in
`packages/shared/src/scopes/bookmarks.scopes.ts`, listed in `catalog.ts` there, `renameBookmarkSchema` in
`packages/shared/src/schemas/`, the two rows in
`apps/api/src/__tests__/route-scopes.inventory.json`, the error rows in
`apps/docs/docs/errors.md` with their messages in every locale, and
`BookmarksModule` in `app.module.ts`.

A non-tenant aggregate (one no workspace owns, like `users`) differs only in
the repository: the port extends `RepositoryPort<Entity>`, reads take no
scope, and the adapter extends `TypeOrmRepositoryBase`, whose
`saveVersioned(entity)` is the versioned write below
(`apps/api/ARCHITECTURE.md`, "Repository port + adapter").

## The resource: `bookmarks.resource.ts`

What the scoped reads filter on, declared once. `keys.organization` is the tenant column; `credentialScope` names the scope group in the catalog.

```typescript
import { defineResource } from '@oppenheimer/backend-authz';

/** Workspace-owned: every member reads every bookmark, so the tenant clause is the only predicate. */
export const BookmarkResource = defineResource({
  subject: 'Bookmark',
  label: 'Bookmarks',
  group: 'control-plane',
  actions: [
    { name: 'read', label: 'View bookmarks' },
    { name: 'update', label: 'Change bookmarks' },
  ],
  keys: { organization: 'organizationId', id: 'id' },
  scopes: ['organization'],
  credentialScope: 'bookmarks',
});
```

## Tokens: `bookmarks.di-tokens.ts`

```typescript
export const BOOKMARK_REPOSITORY = Symbol('BOOKMARK_REPOSITORY');
```

## The aggregate: `domain/bookmark.entity.ts`

Versioned, because a person and a retry can both write it (`nestjs-architecture.md`, "Writing an existing aggregate"). The version is the repository's to move; the event carries its `reason` for the outbox row.

```typescript
import {
  ArgumentInvalidException,
  type CreateVersionedEntityProps,
  VersionedAggregateRoot,
} from '@oppenheimer/backend-ddd/domain';
import type { OrganizationId } from '@oppenheimer/shared';
import { BookmarkRenamedDomainEvent } from './events/bookmark-renamed.domain-event';

export interface BookmarkProps {
  organizationId: OrganizationId;
  title: string;
  url: string;
}

export class BookmarkEntity extends VersionedAggregateRoot<BookmarkProps> {
  static create(create: CreateVersionedEntityProps<BookmarkProps>): BookmarkEntity {
    return new BookmarkEntity(create);
  }

  get organizationId(): OrganizationId {
    return this.props.organizationId;
  }

  get title(): string {
    return this.props.title;
  }

  get url(): string {
    return this.props.url;
  }

  rename(title: string, now: Date): void {
    if (title === this.props.title) return;
    this.props.title = title;
    this.setUpdatedAt(now);
    this.validate();
    this.addEvent(
      new BookmarkRenamedDomainEvent({
        aggregateId: this.id,
        organizationId: this.props.organizationId,
        title,
        reason: 'A person renamed the bookmark',
      }),
    );
  }

  public validate(): void {
    if (!this.props.title.trim()) throw new ArgumentInvalidException('title cannot be empty');
  }
}
```

## The event: `domain/events/bookmark-renamed.domain-event.ts`

```typescript
import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd/domain';
import type { OrganizationId } from '@oppenheimer/shared';

export class BookmarkRenamedDomainEvent extends DomainEvent {
  readonly organizationId: OrganizationId;
  readonly title: string;

  constructor(props: DomainEventProps<BookmarkRenamedDomainEvent>) {
    super(props);
    this.organizationId = props.organizationId;
    this.title = props.title;
  }
}
```

## The catalog: `domain/bookmarks.errors.ts`

The `message` is the problem title and never varies; what does goes in `detail`.

```typescript
import type { ErrorDefinition } from '@oppenheimer/backend-ddd/domain';

export const BookmarkErrors = {
  NOT_FOUND: { code: 'BOOKMARK_001', message: 'Bookmark not found', httpStatus: 404 },
  /** Another write landed between the read and the write, and again on the retry. */
  CHANGED_MEANWHILE: {
    code: 'BOOKMARK_002',
    message: 'The bookmark changed while you were editing it',
    httpStatus: 409,
  },
} satisfies Record<string, ErrorDefinition>;
```

## The named errors: `application/bookmark-errors.factory.ts`

The module raises its own catalog through named classes; a plain
`new AppError(BookmarkErrors…)` inside it fails `named-errors.spec.ts`. Each
class is an `AppError` of its entry, so the problem document is the same. Code
outside the module compares `error.code` with the catalog entry instead.

```typescript
import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { BookmarkErrors } from '../domain/bookmarks.errors';

const { classes } = namedCatalogErrors('Bookmark', BookmarkErrors);

/** The named classes of the `BookmarkErrors` entries this module raises. */
export const BookmarkNotFoundError = classes.NOT_FOUND;
export const BookmarkChangedMeanwhileError = classes.CHANGED_MEANWHILE;
```

## The persistence model: `database/bookmark.orm-entity.ts`

Dates are `TIMESTAMP_COLUMN_TYPE`; the version column backs `writeVersioned`. The index serves the list's filter and order.

```typescript
import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { OrganizationId } from '@oppenheimer/shared';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  UpdateDateColumn,
  VersionColumn,
} from 'typeorm';

@Entity('bookmark')
@Index(['organizationId', 'createdAt', 'id'])
export class BookmarkOrmEntity {
  @PrimaryColumn({ type: 'uuid' })
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  @Column({ type: 'varchar', length: 120 })
  title!: string;

  @Column({ type: 'text' })
  url!: string;

  @VersionColumn({ default: 1 })
  version!: number;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
```

## The port: `database/bookmark.repository.port.ts`

What the handlers need, in the module's words. The list is here, with the arguments that bound it; a finder answers `Option`, never `null`.

```typescript
import type { AccessScope } from '@oppenheimer/backend-authz';
import type { Paginated } from '@oppenheimer/backend-ddd';
import type { Option } from 'oxide.ts';
import type { BookmarkEntity } from '../domain/bookmark.entity';

export interface FindBookmarksParams {
  page: number;
  limit: number;
}

/**
 * Tenant-scoped, so it does not extend `RepositoryPort`: every read takes the
 * request's `AccessScope`, and the list is declared here with what bounds it.
 */
export interface BookmarkRepositoryPort {
  findOneById(scope: AccessScope, id: string): Promise<Option<BookmarkEntity>>;
  findPage(scope: AccessScope, params: FindBookmarksParams): Promise<Paginated<BookmarkEntity>>;
  /** Writes at the version it was loaded at; a stale copy throws `VersionConflictException`. */
  save(entity: BookmarkEntity): Promise<void>;
}
```

## The adapter: `database/bookmark.repository.ts`

The only file that knows both the ORM record and the aggregate. `scopedQuery(scope)` writes the tenant clause from the resource, so no read carries one by hand. The order ends on the id, so pages walk a total order. The write runs in the transaction that stages the events and is conditioned on the loaded version.

```typescript
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import { OutboxService, Paginated, writeVersioned } from '@oppenheimer/backend-ddd';
import { None, type Option, Some } from 'oxide.ts';
import { Repository } from 'typeorm';
import { BookmarkResource } from '../bookmarks.resource';
import type { BookmarkEntity } from '../domain/bookmark.entity';
import { BookmarkMapper } from './bookmark.mapper';
import { BookmarkOrmEntity } from './bookmark.orm-entity';
import type { BookmarkRepositoryPort, FindBookmarksParams } from './bookmark.repository.port';

@Injectable()
export class BookmarkRepository
  extends ScopedRepositoryBase<BookmarkOrmEntity>
  implements BookmarkRepositoryPort
{
  protected readonly resource = BookmarkResource;
  protected readonly alias = 'bookmark';

  constructor(
    @InjectRepository(BookmarkOrmEntity)
    protected readonly repository: Repository<BookmarkOrmEntity>,
    private readonly mapper: BookmarkMapper,
    private readonly outbox: OutboxService,
  ) {
    super();
  }

  async findOneById(scope: AccessScope, id: string): Promise<Option<BookmarkEntity>> {
    const record = await this.scopedQuery(scope).andWhere('bookmark.id = :id', { id }).getOne();
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findPage(
    scope: AccessScope,
    { page, limit }: FindBookmarksParams,
  ): Promise<Paginated<BookmarkEntity>> {
    const [records, count] = await this.scopedQuery(scope)
      // The id breaks ties on createdAt, so pages walk a total order.
      .orderBy('bookmark.createdAt', 'DESC')
      .addOrderBy('bookmark.id', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();
    return new Paginated({
      count,
      page,
      limit,
      data: records.map((record) => this.mapper.toDomain(record)),
    });
  }

  async save(entity: BookmarkEntity): Promise<void> {
    await this.outbox.writeWithEvents([entity], (manager) =>
      writeVersioned(manager, BookmarkOrmEntity, entity, this.mapper.toPersistence(entity)),
    );
    entity.markVersionWritten();
  }
}
```

## The mapper between rows and the domain: `database/bookmark.mapper.ts`

Field-for-field translation for the repository beside it, and nothing else. A rule (a cursor codec, a default, the events a write owes) is a `domain/*.policy.ts` or `*.factory.ts`, and a mapper that imports a `*.domain-event.ts` fails `mapper-imports-domain-event`. It names nothing of `dtos/` (`database-knows-no-response`).

```typescript
import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import { BookmarkEntity } from '../domain/bookmark.entity';
import { BookmarkOrmEntity } from './bookmark.orm-entity';

/** Translation only: no rule, no default the domain decides, no domain event. */
@Injectable()
export class BookmarkMapper implements PersistenceMapper<BookmarkEntity, BookmarkOrmEntity> {
  toPersistence(entity: BookmarkEntity): BookmarkOrmEntity {
    const record = new BookmarkOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.title = entity.title;
    record.url = entity.url;
    return record;
  }

  toDomain(record: BookmarkOrmEntity): BookmarkEntity {
    return BookmarkEntity.create({
      id: record.id,
      version: record.version,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: { organizationId: record.organizationId, title: record.title, url: record.url },
    });
  }
}
```

## The answer: `packages/api-contracts/src/bookmarks/bookmark.response.schema.ts`

The answer is a Zod schema. `.meta({ id })` is the name the OpenAPI document and the generated client give it. An instant is an ISO string (`instantSchema`). The folder's `index.ts` exports the file (`export * from './bookmark.response.schema.js';`), and the API reads it as `@oppenheimer/api-contracts/bookmarks`.

```typescript
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { pageSchema } from '../common/index.js';

export const bookmarkResponseSchema = z
  .object({
    id: uuidSchema,
    title: z.string(),
    url: z.string(),
    createdAt: instantSchema,
    updatedAt: instantSchema,
  })
  .meta({ id: 'BookmarkResponseDto' });

export const bookmarkPageMetaSchema = z
  .object({
    total: z.number().meta({ description: 'Bookmarks that match, across all pages.' }),
    page: z.number().meta({ description: '1-based page number.' }),
    limit: z.number().meta({ description: 'Bookmarks per page.' }),
    totalPages: z.number(),
  })
  .meta({ id: 'BookmarkPageMetaDto' });

export const bookmarkPageResponseSchema = pageSchema(
  bookmarkResponseSchema,
  bookmarkPageMetaSchema,
).meta({ id: 'BookmarkPageResponseDto' });
```

## Its classes: `dtos/bookmark.response.dto.ts`

One line for each schema a route names. A class with fields of its own fails `hand-written-response`.

```typescript
import {
  bookmarkPageResponseSchema,
  bookmarkResponseSchema,
} from '@oppenheimer/api-contracts/bookmarks';
import { createZodDto } from 'nestjs-zod';

export class BookmarkResponseDto extends createZodDto(bookmarkResponseSchema) {}

export class BookmarkPageResponseDto extends createZodDto(bookmarkPageResponseSchema) {}
```

## The mapper that builds the answer: `dtos/bookmark-response.mapper.ts`

The fields a client is shown, and the page envelope. It is the one place a response DTO is built: a controller that writes `new BookmarkResponseDto()` or `as BookmarkResponseDto` fails `response-dto-outside-mapper`. It is handed the entity and never sees the ORM record (`orm-entity-stays-in-database`).

```typescript
import { Injectable } from '@nestjs/common';
import { toPageMeta } from '@oppenheimer/backend-core';
import type { Paginated, ResponseMapper } from '@oppenheimer/backend-ddd';
import type { BookmarkEntity } from '../domain/bookmark.entity';
import { BookmarkPageResponseDto, BookmarkResponseDto } from './bookmark.response.dto';

@Injectable()
export class BookmarkResponseMapper implements ResponseMapper<BookmarkEntity, BookmarkResponseDto> {
  toResponse(entity: BookmarkEntity): BookmarkResponseDto {
    const dto = new BookmarkResponseDto();
    dto.id = entity.id;
    dto.title = entity.title;
    dto.url = entity.url;
    dto.createdAt = entity.createdAt.toISOString();
    dto.updatedAt = entity.updatedAt.toISOString();
    return dto;
  }

  toPageResponse(page: Paginated<BookmarkEntity>): BookmarkPageResponseDto {
    const dto = new BookmarkPageResponseDto();
    dto.data = page.data.map((bookmark) => this.toResponse(bookmark));
    dto.meta = toPageMeta(page);
    return dto;
  }
}
```

## The paginated read: `queries/find-bookmarks/find-bookmarks.request.dto.ts`

The page and limit come from `paginationSchema`; a filter extends it (`paginationSchema.extend({ … })`), and a schema the client also reads goes in `@oppenheimer/shared`.

```typescript
import { paginationSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindBookmarksRequest extends createZodDto(paginationSchema) {}
```

## `queries/find-bookmarks/find-bookmarks.query.ts`

```typescript
import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';

export class FindBookmarksQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly page: number;
  readonly limit: number;

  constructor(props: { scope: AccessScope; page: number; limit: number }) {
    super();
    this.scope = props.scope;
    this.page = props.page;
    this.limit = props.limit;
  }
}
```

## `queries/find-bookmarks/find-bookmarks.query-handler.ts`

Injects the port by its token and asks it for one page. The handler holds no query and no paging arithmetic.

```typescript
import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import type { Paginated } from '@oppenheimer/backend-ddd';
import { BOOKMARK_REPOSITORY } from '../../bookmarks.di-tokens';
import type { BookmarkRepositoryPort } from '../../database/bookmark.repository.port';
import type { BookmarkEntity } from '../../domain/bookmark.entity';
import { FindBookmarksQuery } from './find-bookmarks.query';

@QueryHandler(FindBookmarksQuery)
export class FindBookmarksQueryHandler
  implements IQueryHandler<FindBookmarksQuery, Paginated<BookmarkEntity>>
{
  constructor(
    @Inject(BOOKMARK_REPOSITORY)
    private readonly bookmarks: BookmarkRepositoryPort,
  ) {}

  execute(query: FindBookmarksQuery): Promise<Paginated<BookmarkEntity>> {
    return this.bookmarks.findPage(query.scope, { page: query.page, limit: query.limit });
  }
}
```

## `queries/find-bookmarks/find-bookmarks.http.controller.ts`

Dispatches and maps. The response is the page DTO, not `[BookmarkResponseDto]`: a `@Get` that declares a bare array fails `list-route-unbounded` unless a `// Bounded: <why>` line among its decorators names what keeps the list small.

```typescript
import { Controller, Get, Query, UseGuards, UseInterceptors, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { Paginated } from '@oppenheimer/backend-ddd';
import { PAGINATION } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { BookmarkEntity } from '../../domain/bookmark.entity';
import { BookmarkPageResponseDto } from '../../dtos/bookmark.response.dto';
import { BookmarkResponseMapper } from '../../dtos/bookmark-response.mapper';
import { FindBookmarksQuery } from './find-bookmarks.query';
import { FindBookmarksRequest } from './find-bookmarks.request.dto';

@ApiTags('Bookmarks')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bookmarks')
export class FindBookmarksHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: BookmarkResponseMapper,
  ) {}

  @Get()
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Bookmark' })
  @RequireScopes('bookmarks:read')
  @ApiOperation({
    summary: 'One page of the bookmarks in the caller’s workspace',
    description: 'Newest first. A page past the last one is empty, and `total` counts them all.',
  })
  @ApiQuery({ name: 'page', required: false, type: Number, description: 'Page number (default 1)' })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    description: `Bookmarks per page: ${PAGINATION.DEFAULT_LIMIT} unless asked, at most ${PAGINATION.MAX_LIMIT}.`,
  })
  @ApiResponse({ status: 200, type: BookmarkPageResponseDto })
  @ApiProblemResponse({ status: 400, description: 'Invalid query', code: 'VALIDATION_FAILED' })
  async list(
    @CurrentAccessScope() scope: AccessScope,
    @Query() query: FindBookmarksRequest,
  ): Promise<BookmarkPageResponseDto> {
    const page = await this.queryBus.execute<FindBookmarksQuery, Paginated<BookmarkEntity>>(
      new FindBookmarksQuery({ scope, page: query.page, limit: query.limit }),
    );
    return this.mapper.toPageResponse(page);
  }
}
```

## The read-back: `queries/find-bookmark/find-bookmark.query.ts`

```typescript
import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';

export class FindBookmarkQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly bookmarkId: string;

  constructor(props: { scope: AccessScope; bookmarkId: string }) {
    super();
    this.scope = props.scope;
    this.bookmarkId = props.bookmarkId;
  }
}
```

## `queries/find-bookmark/find-bookmark.query-handler.ts`

A slice with a handler and no controller is reachable: the bus dispatches it.

```typescript
import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireFound } from '@oppenheimer/backend-core';
import { BookmarkNotFoundError } from '../../application/bookmark-errors.factory';
import { BOOKMARK_REPOSITORY } from '../../bookmarks.di-tokens';
import type { BookmarkRepositoryPort } from '../../database/bookmark.repository.port';
import type { BookmarkEntity } from '../../domain/bookmark.entity';
import { FindBookmarkQuery } from './find-bookmark.query';

@QueryHandler(FindBookmarkQuery)
export class FindBookmarkQueryHandler implements IQueryHandler<FindBookmarkQuery, BookmarkEntity> {
  constructor(
    @Inject(BOOKMARK_REPOSITORY)
    private readonly bookmarks: BookmarkRepositoryPort,
  ) {}

  async execute(query: FindBookmarkQuery): Promise<BookmarkEntity> {
    return requireFound(
      await this.bookmarks.findOneById(query.scope, query.bookmarkId),
      BookmarkNotFoundError,
      { detail: `No bookmark with id ${query.bookmarkId}` },
    );
  }
}
```

## The command: `commands/rename-bookmark/rename-bookmark.command.ts`

```typescript
import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';

export class RenameBookmarkCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly bookmarkId: string;
  readonly title: string;

  constructor(props: CommandProps<RenameBookmarkCommand>) {
    super(props);
    this.scope = props.scope;
    this.bookmarkId = props.bookmarkId;
    this.title = props.title;
  }
}
```

## `commands/rename-bookmark/rename-bookmark.command-handler.ts`

Load through the port, decide in the domain, save through the port, answer the id. The time comes from the injected `Clock`, read once. `retryOnVersionConflict` runs the whole attempt once more on a fresh read; losing twice answers the module's own code.

```typescript
import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock, requireFound } from '@oppenheimer/backend-core';
import {
  type AggregateID,
  retryOnVersionConflict,
  VersionConflictException,
} from '@oppenheimer/backend-ddd';
import {
  BookmarkChangedMeanwhileError,
  BookmarkNotFoundError,
} from '../../application/bookmark-errors.factory';
import { BOOKMARK_REPOSITORY } from '../../bookmarks.di-tokens';
import type { BookmarkRepositoryPort } from '../../database/bookmark.repository.port';
import { RenameBookmarkCommand } from './rename-bookmark.command';

/** A rename that loses to another write is made once more on a fresh read. */
@CommandHandler(RenameBookmarkCommand)
export class RenameBookmarkCommandHandler
  implements ICommandHandler<RenameBookmarkCommand, AggregateID>
{
  constructor(
    @Inject(BOOKMARK_REPOSITORY)
    private readonly bookmarks: BookmarkRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute(command: RenameBookmarkCommand): Promise<AggregateID> {
    const now = this.clock.now().toDate();
    try {
      return await retryOnVersionConflict(async () => {
        const bookmark = requireFound(
          await this.bookmarks.findOneById(command.scope, command.bookmarkId),
          BookmarkNotFoundError,
          { detail: `No bookmark with id ${command.bookmarkId}` },
        );
        bookmark.rename(command.title, now);
        await this.bookmarks.save(bookmark);
        return bookmark.id;
      });
    } catch (error) {
      if (error instanceof VersionConflictException) {
        throw new BookmarkChangedMeanwhileError({ cause: error });
      }
      throw error;
    }
  }
}
```

## `commands/rename-bookmark/rename-bookmark.request.dto.ts`

```typescript
import { renameBookmarkSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class RenameBookmarkRequest extends createZodDto(renameBookmarkSchema) {}
```

## `commands/rename-bookmark/rename-bookmark.http.controller.ts`

The command answers an id; the controller reads the bookmark back with a query and maps it. Every failure the handler can raise, and the 400 of the body's schema, has an `@ApiProblemResponse`.

```typescript
import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Patch,
  UseGuards,
  UseInterceptors,
  Version,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { BookmarkEntity } from '../../domain/bookmark.entity';
import { BookmarkResponseDto } from '../../dtos/bookmark.response.dto';
import { BookmarkResponseMapper } from '../../dtos/bookmark-response.mapper';
import { FindBookmarkQuery } from '../../queries/find-bookmark/find-bookmark.query';
import { RenameBookmarkCommand } from './rename-bookmark.command';
import { RenameBookmarkRequest } from './rename-bookmark.request.dto';

@ApiTags('Bookmarks')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bookmarks')
export class RenameBookmarkHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: BookmarkResponseMapper,
  ) {}

  @Patch(':id')
  @Version('1')
  @CheckPolicies({ action: 'update', subject: 'Bookmark' })
  @RequireScopes('bookmarks:write')
  @ApiOperation({
    summary: 'Rename a bookmark',
    description:
      'Only the title changes: the address stays. Answers with the bookmark as it is now.',
  })
  @ApiResponse({ status: 200, type: BookmarkResponseDto })
  @ApiProblemResponse({ status: 400, description: 'Invalid body', code: 'VALIDATION_FAILED' })
  @ApiProblemResponse({ status: 404, description: 'Bookmark not found', code: 'BOOKMARK_001' })
  @ApiProblemResponse({
    status: 409,
    description: 'Someone else wrote the bookmark meanwhile, again on the retry',
    code: 'BOOKMARK_002',
  })
  async rename(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: RenameBookmarkRequest,
  ): Promise<BookmarkResponseDto> {
    const bookmarkId = await this.commandBus.execute<RenameBookmarkCommand, AggregateID>(
      new RenameBookmarkCommand({ scope, bookmarkId: id, title: body.title }),
    );
    const bookmark = await this.queryBus.execute<FindBookmarkQuery, BookmarkEntity>(
      new FindBookmarkQuery({ scope, bookmarkId }),
    );
    return this.mapper.toResponse(bookmark);
  }
}
```

## Wiring: `bookmarks.module.ts`

Handlers, the two mappers, and the port bound to its adapter. A tenant-scoped module registers its resource with the authorization kernel (`AuthzKernelModule.forFeature`, as `projects` and `hosts` do); without it the resource is missing from the authorization catalog. `exports` lists what another module injects, and that is only what a module publishes (its ports by their tokens), never the adapter class.

```typescript
import { Module, type Provider } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthzModule as AuthzKernelModule } from '@oppenheimer/backend-authz';
import { BOOKMARK_REPOSITORY } from './bookmarks.di-tokens';
import { BookmarkResource } from './bookmarks.resource';
import { RenameBookmarkCommandHandler } from './commands/rename-bookmark/rename-bookmark.command-handler';
import { RenameBookmarkHttpController } from './commands/rename-bookmark/rename-bookmark.http.controller';
import { BookmarkMapper } from './database/bookmark.mapper';
import { BookmarkOrmEntity } from './database/bookmark.orm-entity';
import { BookmarkRepository } from './database/bookmark.repository';
import { BookmarkResponseMapper } from './dtos/bookmark-response.mapper';
import { FindBookmarkQueryHandler } from './queries/find-bookmark/find-bookmark.query-handler';
import { FindBookmarksHttpController } from './queries/find-bookmarks/find-bookmarks.http.controller';
import { FindBookmarksQueryHandler } from './queries/find-bookmarks/find-bookmarks.query-handler';

const commandHandlers: Provider[] = [RenameBookmarkCommandHandler];
const queryHandlers: Provider[] = [FindBookmarksQueryHandler, FindBookmarkQueryHandler];

@Module({
  imports: [
    CqrsModule,
    TypeOrmModule.forFeature([BookmarkOrmEntity]),
    AuthzKernelModule.forFeature([BookmarkResource]),
  ],
  controllers: [FindBookmarksHttpController, RenameBookmarkHttpController],
  providers: [
    ...commandHandlers,
    ...queryHandlers,
    BookmarkMapper,
    BookmarkResponseMapper,
    { provide: BOOKMARK_REPOSITORY, useClass: BookmarkRepository },
  ],
})
export class BookmarksModule {}
```

## The port's fake: `__tests__/bookmarks-ports.spec-support.ts`

One for each port, listing every method. A spec gives the answers it expects, and any other call throws, where a port cast from `{}` answers `undefined` (`testing-backend.md`, "Tiers").

```typescript
import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { BookmarkRepositoryPort } from '../database/bookmark.repository.port';

export function bookmarkRepositoryFake(
  answers: Partial<BookmarkRepositoryPort> = {},
): PortFake<BookmarkRepositoryPort> {
  const fake = fakeOf<BookmarkRepositoryPort>('BookmarkRepositoryPort');
  return fake.track({
    findOneById: vi.fn(answers.findOneById ?? fake.unexpected('findOneById')),
    findPage: vi.fn(answers.findPage ?? fake.unexpected('findPage')),
    save: vi.fn(answers.save ?? fake.unexpected('save')),
  });
}
```

## The aggregate's spec: `__tests__/bookmark.entity.spec.ts`

A rule in `domain/` has a spec of its own: the entity, no container and no fake.

```typescript
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { BookmarkEntity } from '../domain/bookmark.entity';

const now = new Date('2026-01-01T00:00:00Z');

function bookmark(): BookmarkEntity {
  return BookmarkEntity.create({
    id: 'bookmark-1',
    props: { organizationId: testId('org-1'), title: 'Runbook', url: 'https://example.com' },
  });
}

/** What a rename changes, what it tells the rest of the product, and what it refuses. */
describe('BookmarkEntity', () => {
  it('tells of a new title once, and of the one it has not at all', () => {
    const renamed = bookmark();
    renamed.rename('Runbook', now);
    expect(renamed.domainEvents).toEqual([]);

    renamed.rename('Deploys', now);
    expect(renamed.title).toBe('Deploys');
    expect(renamed.updatedAt).toEqual(now);
    expect(renamed.domainEvents).toEqual([expect.objectContaining({ title: 'Deploys' })]);
  });

  it('refuses a title of nothing but spaces', () => {
    const refused = { code: 'GENERIC.ARGUMENT_INVALID' };
    expect(() => bookmark().rename('  ', now)).toThrow(expect.objectContaining(refused));
  });
});
```

## The handler's spec: `commands/rename-bookmark/__tests__/rename-bookmark.command-handler.spec.ts`

The handler made with `new` over the fake: what it does when the port says no.

```typescript
import type { AccessScope } from '@oppenheimer/backend-authz';
import { FakeClock, Time } from '@oppenheimer/backend-core';
import { VersionConflictException } from '@oppenheimer/backend-ddd';
import { None, Some } from 'oxide.ts';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { bookmarkRepositoryFake } from '../../../__tests__/bookmarks-ports.spec-support';
import { BookmarkEntity } from '../../../domain/bookmark.entity';
import { RenameBookmarkCommand } from '../rename-bookmark.command';
import { RenameBookmarkCommandHandler } from '../rename-bookmark.command-handler';

const scope: AccessScope = {
  userId: testId('user-1'),
  organizationId: testId('org-1'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};
const rename = new RenameBookmarkCommand({ scope, bookmarkId: 'bookmark-1', title: 'Deploys' });
const clock = new FakeClock(Time.fromDate(new Date('2026-01-01T00:00:00Z')));

const stored = () =>
  BookmarkEntity.create({
    id: 'bookmark-1',
    props: { organizationId: testId('org-1'), title: 'Runbook', url: 'https://example.com' },
  });

/** What the caller is told when the bookmark is not theirs, or someone else keeps writing it. */
describe('RenameBookmarkCommandHandler', () => {
  it('reports a bookmark outside the scope as missing', async () => {
    const bookmarks = bookmarkRepositoryFake({ findOneById: async () => None });

    const renaming = new RenameBookmarkCommandHandler(bookmarks, clock).execute(rename);

    await expect(renaming).rejects.toMatchObject({ code: 'BOOKMARK_001' });
  });

  it('says the bookmark changed when it loses on the retry too, and keeps why for the log', async () => {
    const conflict = new VersionConflictException('stale');
    const bookmarks = bookmarkRepositoryFake({
      findOneById: async () => Some(stored()),
      save: () => Promise.reject(conflict),
    });

    const renaming = new RenameBookmarkCommandHandler(bookmarks, clock).execute(rename);

    await expect(renaming).rejects.toMatchObject({ code: 'BOOKMARK_002', cause: conflict });
    expect(bookmarks.save).toHaveBeenCalledTimes(2);
  });
});
```
