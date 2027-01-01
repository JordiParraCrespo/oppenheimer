import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import { Clock, likeContains } from '@oppenheimer/backend-core';
import {
  type KeysetCursor,
  type KeysetOrder,
  type KeysetPage,
  keysetAfter,
  keysetPage,
  OutboxService,
} from '@oppenheimer/backend-ddd';
import {
  type BotId,
  type HostId,
  type OrganizationId,
  type ProjectId,
  SESSION_CHILD_MAX_RUNNING,
  SESSION_SEARCH_FIELDS,
  type SessionId,
  type SessionSearchField,
  type UserId,
} from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import { DataSource, type EntityManager, Repository, type SelectQueryBuilder } from 'typeorm';
import type { RecentFolder } from '../application/recent-folders.port';
import { SessionNotFoundError } from '../application/session-errors.factory';
import type { SessionCheckoutEntity } from '../domain/checkouts/session-checkout.entity';
import type { SessionCloudRunEntity } from '../domain/cloud/session-cloud-run.entity';
import { type ConversationMark, conversationRenameDue } from '../domain/naming/session-name.policy';
import {
  groupSessionHits,
  SESSION_NAME_HIT,
  SESSION_SEARCH_HITS_PER_SESSION,
  SESSION_SEARCH_KINDS,
} from '../domain/session-search.policy';
import {
  CLOSED_SESSION_STATE,
  HELD_SESSION_STATES,
  isDerivedName,
  RUNNING_SESSION_STATES,
  SESSION_EVENT_KINDS,
  type SessionFold,
} from '../domain/session-state.policy';
import type { SessionTurnFold } from '../domain/transcript/session-turn.policy';
import type { WorkSessionEntity } from '../domain/work-session.entity';
import {
  payloadBytes,
  SESSION_EVENT_PAYLOAD_MAX_BYTES,
  type WorkSessionEventEntity,
} from '../domain/work-session-event.entity';
import { SessionResource } from '../sessions.resource';
import { HostFoldersMapper } from './host-folders.mapper';
import { SessionCheckoutOrmEntity } from './session-checkout.orm-entity';
import { SessionCheckoutRepository } from './session-checkout.repository';
import { SessionCloudRunOrmEntity } from './session-cloud-run.orm-entity';
import { SessionCloudRunRepository } from './session-cloud-run.repository';
import { SessionTurnRepository } from './session-turn.repository';
import { WorkSessionMapper } from './work-session.mapper';
import { WorkSessionOrmEntity } from './work-session.orm-entity';
import type {
  HostSessionRow,
  NewSessionEvent,
  SessionAppendOutcome,
  SessionAttachRow,
  SessionCreateOutcome,
  SessionEventPage,
  SessionFilters,
  SessionListCursor,
  SessionListPage,
  SessionSearchCriteria,
  SessionSearchMatch,
  WorkSessionRepositoryPort,
} from './work-session.repository.port';
import { type SearchedRow, WorkSessionEventMapper } from './work-session-event.mapper';
import { WorkSessionEventRepository } from './work-session-event.repository';

/** Sessions the system's own reads load at a time (`inBatches`). */
const SYSTEM_BATCH = 500;

/**
 * The append's locking and batching rules are the port's (`appendEvents`) and
 * `WorkSessionEventRepository.insertBatch`'s.
 *
 * **The reads carry no tenant clause of their own**: `ScopedRepositoryBase` with
 * `SessionResource` is the whole of it, so a query and `ability.can()` cannot
 * disagree about a scope.
 */
@Injectable()
export class WorkSessionRepository
  extends ScopedRepositoryBase<WorkSessionOrmEntity>
  implements WorkSessionRepositoryPort
{
  protected readonly resource = SessionResource;
  protected readonly alias = 'session';
  // The aggregate's other tables, each in a file of its own. They are not
  // providers: nothing but this adapter writes them, always on the
  // transaction it opened.
  private readonly checkouts: SessionCheckoutRepository;
  private readonly cloudRuns: SessionCloudRunRepository;
  private readonly turns: SessionTurnRepository;
  private readonly log: WorkSessionEventRepository;

  constructor(
    @InjectRepository(WorkSessionOrmEntity)
    protected readonly repository: Repository<WorkSessionOrmEntity>,
    private readonly dataSource: DataSource,
    private readonly mapper: WorkSessionMapper,
    private readonly outbox: OutboxService,
    private readonly clock: Clock,
  ) {
    super();
    this.checkouts = new SessionCheckoutRepository(repository.manager);
    this.cloudRuns = new SessionCloudRunRepository(repository.manager);
    this.turns = new SessionTurnRepository();
    this.log = new WorkSessionEventRepository(repository.manager);
  }

  async createIfUnclaimed(
    session: WorkSessionEntity,
    events: NewSessionEvent[],
  ): Promise<SessionCreateOutcome> {
    const record = this.mapper.toPersistence(session);

    const created = await this.outbox.transaction(async (manager) => {
      // A cloud session's id comes from its key (`cloudSessionIdOf`), so two
      // requests under one key also share a primary key, which the insert's
      // conflict target does not name. The second waits here and then reads the
      // first as taken, instead of failing on the id.
      if (record.place === 'cloud' && record.idempotencyKey !== null) {
        await manager.query(
          `SELECT pg_advisory_xact_lock(hashtext('work_session.create:' || $1 || ':' || $2))`,
          [record.organizationId, record.idempotencyKey],
        );
      }
      // The project is locked **in this transaction**, before the insert, and the
      // archive command takes `FOR UPDATE` on the same row. That is what makes
      // "an archived project holds no unresolved session" true rather than
      // probable: an archive that commits first turns this into zero rows (a
      // locking read re-checks its qualification against the updated row), and an
      // archive that arrives second waits here and then sees the session.
      //
      // The statement names another module's table, which the composite foreign
      // key already does; the lock has to sit in the transaction that inserts, and
      // that transaction is here.
      const active: { id: string }[] = await manager.query(
        `SELECT "id" FROM "project"
          WHERE "id" = $1 AND "organizationId" = $2 AND "archivedAt" IS NULL
          FOR SHARE`,
        [record.projectId, record.organizationId],
      );
      if (active.length === 0) return 'project-archived' as const;
      // The same for the host, whose unpair is an update of this row: an unpair
      // that commits first turns this into zero rows, and one that arrives second
      // waits for the session, which the unpair then stops like any other and an
      // account's erasure, a step after its unpair, deletes. A cloud session has
      // no host to lock.
      if (record.hostId !== null) {
        const paired: { id: string }[] = await manager.query(
          `SELECT "id" FROM "host" WHERE "id" = $1 AND "unpairedAt" IS NULL FOR SHARE`,
          [record.hostId],
        );
        if (paired.length === 0) return 'host-unpaired' as const;
      }

      // A child holds its parent's running-children cap here, in the
      // transaction that inserts it: a lock on the parent's id makes the next
      // spawn for the same parent wait until this one commits, on any API
      // process, and the count under it sees every child already in. A
      // retry of this same create (its key) is not counted against itself.
      if (record.parentSessionId !== null) {
        await manager.query(
          `SELECT pg_advisory_xact_lock(hashtext('work_session.children:' || $1))`,
          [record.parentSessionId],
        );
        const [{ running }]: { running: number }[] = await manager.query(
          `SELECT count(*)::int AS "running" FROM "work_session"
            WHERE "parentSessionId" = $1 AND "organizationId" = $2
              AND "state" = ANY($4) AND "stoppedAt" IS NULL
              AND "idempotencyKey" IS DISTINCT FROM $3`,
          [
            record.parentSessionId,
            record.organizationId,
            record.idempotencyKey,
            [...RUNNING_SESSION_STATES],
          ],
        );
        if (running >= SESSION_CHILD_MAX_RUNNING) return 'too-many-children' as const;
      }

      // The conflict target is the client's own key, so the statement itself
      // answers whether this request created the session — no second query that
      // assumes it won, and no second directory and branch on a retry.
      const inserted: { id: string }[] = await manager.query(
        `INSERT INTO "work_session"
           ("id", "organizationId", "projectId", "createdByUserId", "hostId", "name",
            "nameSource", "slug", "agent", "cwdCheckoutId", "idempotencyKey",
            "state", "stateSeq", "agentSessionId", "lastEventAt", "stoppedAt", "origin",
            "place", "folderPath", "botId", "parentSessionId", "childOptions")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
         -- The index is partial, so its predicate has to be repeated or Postgres
         -- cannot infer which constraint is meant.
         ON CONFLICT ("organizationId", "idempotencyKey")
           WHERE "idempotencyKey" IS NOT NULL
           DO NOTHING
         RETURNING "id"`,
        [
          record.id,
          record.organizationId,
          record.projectId,
          record.createdByUserId,
          record.hostId,
          record.name,
          record.nameSource,
          record.slug,
          record.agent,
          // Deliberately null on the insert: the foreign key is
          // `(id, cwdCheckoutId) → session_checkout (sessionId, id)`, so the
          // checkout has to exist first. The fold's update below writes the real
          // value, inside this same transaction.
          null,
          record.idempotencyKey,
          record.state,
          record.stateSeq,
          record.agentSessionId,
          record.lastEventAt,
          record.stoppedAt,
          record.origin,
          record.place,
          record.folderPath,
          record.botId,
          record.parentSessionId,
          record.childOptions === null ? null : JSON.stringify(record.childOptions),
        ],
      );
      if (inserted.length === 0) return 'taken' as const;

      await this.checkouts.insert(manager, session.checkouts);
      if (session.cloudRun) await this.cloudRuns.insert(manager, session.cloudRun);
      await this.appendWithin(manager, session, events);
      return 'created' as const;
    });

    if (
      created === 'project-archived' ||
      created === 'host-unpaired' ||
      created === 'too-many-children'
    ) {
      return { session, created: false, refused: created };
    }
    if (created === 'taken') {
      const existing: Option<WorkSessionEntity> = session.idempotencyKey
        ? await this.findOneByKeyUnscoped(session.organizationId, session.idempotencyKey)
        : None;
      if (existing.isSome()) {
        return { session: existing.unwrap(), created: false, refused: null };
      }
      // allow(plain-error): only a conflict on its key refuses the insert, and then that key's row is there
      throw new Error(`Session ${session.id} was neither inserted nor already present`);
    }

    session.clearEvents();
    return { session, created: true, refused: null };
  }

  saveCloudRunIf(run: SessionCloudRunEntity, runIdAtLoad: string): Promise<boolean> {
    return this.cloudRuns.saveIf(run, runIdAtLoad);
  }

  async appendEvents(
    session: WorkSessionEntity,
    events: NewSessionEvent[],
  ): Promise<SessionAppendOutcome> {
    const outcome = await this.outbox.transaction((manager) =>
      this.appendWithin(manager, session, events),
    );
    session.clearEvents();
    return outcome;
  }

  async appendEventsIf(
    session: WorkSessionEntity,
    events: NewSessionEvent[],
    holds: (fold: SessionFold, latestTurn: SessionTurnFold | null) => boolean,
  ): Promise<SessionAppendOutcome | null> {
    const outcome = await this.outbox.transaction(async (manager) => {
      const locked = await this.lock(manager, session.id);
      if (!locked) return null;
      session.reseatFold(this.mapper.foldOf(locked));
      await this.reseatLatestTurn(manager, session);
      if (!holds(session.fold, session.latestTurn)) return null;
      return this.appendLocked(manager, session, events);
    });
    session.clearEvents();
    return outcome;
  }

  whileStopOwed(
    session: WorkSessionEntity,
    since: Date,
    send: () => Promise<boolean>,
  ): Promise<boolean> {
    return this.outbox.transaction(async (manager) => {
      const locked = await this.lock(manager, session.id);
      const owed = locked ? this.mapper.foldOf(locked).stopOwedSince : null;
      return owed?.getTime() === since.getTime() ? send() : false;
    });
  }

  async appendConversationName(
    session: WorkSessionEntity,
    event: NewSessionEvent,
    mark: ConversationMark,
  ): Promise<boolean> {
    const outcome = await this.outbox.transaction(async (manager) => {
      const locked = await this.lock(manager, session.id);
      if (!locked) return null;
      session.reseatFold(this.mapper.foldOf(locked));
      await this.reseatLatestTurn(manager, session);
      if (!isDerivedName(session.fold.nameSource)) return null;
      // Read under the row lock every namer takes, so a title from another
      // replica that landed while this one's model was thinking is seen here.
      const last = await new WorkSessionEventRepository(manager).findConversationNameMark(
        session.id,
      );
      if (!conversationRenameDue(last.into(null), mark, Number.POSITIVE_INFINITY)) return null;
      return this.appendLocked(manager, session, [event]);
    });
    session.clearEvents();
    return outcome !== null;
  }

  async appendEventsForHost(
    hostId: HostId,
    sessionId: SessionId,
    events: NewSessionEvent[],
  ): Promise<Option<{ session: WorkSessionEntity; outcome: SessionAppendOutcome }>> {
    const appended = await this.outbox.transaction(async (manager) => {
      const locked = await this.lock(manager, sessionId);
      // Missing and somebody else's answer alike, so a host cannot probe for ids.
      if (!locked || locked.hostId !== hostId) return null;
      // The aggregate is built from the locked row, which is what the fold would
      // re-seat onto anyway. Checkouts are loaded only when the batch retires one:
      // the append never writes a checkout, `validate()` does not read them, and
      // `session.checkout_removed` is the one entry whose fold touches them.
      const retires = events.some((event) => event.kind === SESSION_EVENT_KINDS.CHECKOUT_REMOVED);
      const checkouts = retires ? await this.checkouts.findForSession(manager, sessionId) : [];
      const session = this.mapper.toDomain(locked, checkouts);
      const outcome = await this.appendLocked(manager, session, events);
      return { session, outcome };
    });
    if (!appended) return None;
    appended.session.clearEvents();
    return Some(appended);
  }

  async appendMove(
    session: WorkSessionEntity,
    targetProjectId: ProjectId,
    events: NewSessionEvent[],
  ): Promise<'moved' | 'project-archived'> {
    const outcome = await this.outbox.transaction(async (manager) => {
      const active: { id: string }[] = await manager.query(
        `SELECT "id" FROM "project"
          WHERE "id" = $1 AND "organizationId" = $2 AND "archivedAt" IS NULL
          FOR SHARE`,
        [targetProjectId, session.organizationId],
      );
      if (active.length === 0) return 'project-archived' as const;
      await this.appendWithin(manager, session, events);
      return 'moved' as const;
    });
    if (outcome === 'moved') session.clearEvents();
    return outcome;
  }

  async insertCheckout(
    session: WorkSessionEntity,
    checkout: SessionCheckoutEntity,
    events: NewSessionEvent[],
  ): Promise<SessionAppendOutcome> {
    const outcome = await this.outbox.transaction(async (manager) => {
      await this.checkouts.insert(manager, [checkout]);
      return this.appendWithin(manager, session, events);
    });
    session.clearEvents();
    return outcome;
  }

  async retireCheckout(
    session: WorkSessionEntity,
    checkout: SessionCheckoutEntity,
    events: NewSessionEvent[],
  ): Promise<SessionAppendOutcome> {
    const outcome = await this.outbox.transaction(async (manager) => {
      // The append runs first: folding `session.checkout_removed` is what marks the
      // child and steps the agent out of it, so `removedAt` below is written from
      // what the log said rather than from a value the caller set beside it.
      const appended = await this.appendWithin(manager, session, events);
      await this.checkouts.retire(manager, checkout, this.clock.now().toDate());
      return appended;
    });
    session.clearEvents();
    return outcome;
  }

  async findAllPaginated(scope: AccessScope, filters: SessionFilters): Promise<SessionListPage> {
    const query = this.scopedQuery(scope);
    if (filters.projectId) query.andWhere('session.projectId = :projectId', filters);
    if (filters.hostId) query.andWhere('session.hostId = :hostId', filters);
    if (filters.state) query.andWhere('session.state = :state', filters);
    if (filters.agent) query.andWhere('session.agent = :agent', filters);
    if (filters.resolved !== undefined) {
      query.andWhere(`session.state ${filters.resolved ? '=' : '<>'} :resolvedState`, {
        resolvedState: CLOSED_SESSION_STATE,
      });
    }
    if (filters.q) {
      // The project and the checkouts are read by the ids the scoped root
      // query already admits, never on their own.
      query.andWhere(`(${SESSION_SEARCH_FIELDS.map((field) => SEARCHED[field]).join(' OR ')})`, {
        pattern: likeContains(filters.q),
        unassigned: filters.unassigned ?? false,
      });
    }
    if (filters.githubRepoId !== undefined) {
      // A live checkout of the repository. The child table is read by the
      // session ids the scoped root query already admits, never on its own.
      query.andWhere(
        `EXISTS (SELECT 1 FROM "session_checkout" checkout
                  WHERE checkout."sessionId" = session.id
                    AND checkout."githubRepoId" = :githubRepoId
                    AND checkout."removedAt" IS NULL)`,
        { githubRepoId: String(filters.githubRepoId) },
      );
    }
    const sort = filters.sort ?? 'recent';
    const key = SORT_KEYS[sort];
    applySort(query, sort);
    // The sort key as Postgres prints it, for the next cursor (see `encodeSessionListCursor`).
    query.addSelect(`(${key.expression})::text`, 'sortKey');

    if (filters.cursor) {
      // A row comparison, so the walk resumes exactly after the last row it
      // returned and never counts: `(key, id)` is unique.
      const after = keysetAfter(keysetOrderOf(sort), filters.cursor);
      query.andWhere(after.sql, after.params);
      // One more than asked for, so "is there another page" needs no count.
      const page = keysetPage(
        await this.pageOf(query.limit(filters.limit + 1)),
        filters.limit,
        (row) => ({ key: row.sortKey, id: row.record.id }),
      );
      return {
        data: await this.withCheckoutsAll(page.items.map((row) => row.record)),
        limit: filters.limit,
        nextCursor: page.next ? { sort, ...page.next } : null,
      };
    }

    const [total, rows] = await Promise.all([
      query.clone().getCount(),
      this.pageOf(query.offset((filters.page - 1) * filters.limit).limit(filters.limit)),
    ]);
    return {
      data: await this.withCheckoutsAll(rows.map((row) => row.record)),
      limit: filters.limit,
      total,
      page: filters.page,
      nextCursor: filters.page * filters.limit < total ? cursorAfter(sort, rows) : null,
    };
  }

  async search(scope: AccessScope, criteria: SessionSearchCriteria): Promise<SessionSearchMatch[]> {
    // The scope's own predicate, as a sub-query over the sessions it admits
    // (with the filters on the session row): the log has no tenant column,
    // and rewriting the scope by hand is how a read ends up scoped apart
    // from the reads beside it.
    const reachable = this.scopedQuery(scope).select('session.id');
    if (criteria.projectId) {
      reachable.andWhere('session.projectId = :projectId', { projectId: criteria.projectId });
    }
    if (criteria.hostId)
      reachable.andWhere('session.hostId = :hostId', { hostId: criteria.hostId });
    const [sessions, parameters] = reachable.getQueryAndParameters();
    const at = parameters.length;
    const values: unknown[] = [
      ...parameters,
      criteria.query,
      criteria.limit,
      SESSION_SEARCH_HITS_PER_SESSION,
    ];
    let eventSince = '';
    let nameSince = '';
    if (criteria.since) {
      values.push(criteria.since);
      eventSince = `AND e."occurredAt" >= $${values.length}`;
      nameSince = `AND COALESCE(s."lastEventAt", s."createdAt") >= $${values.length}`;
    }
    // The kinds are literals: they prove the partial index's predicate in any
    // plan, a bound value only in one made for that value. They are the
    // policy's own constants.
    const kinds = SESSION_SEARCH_KINDS.map((kind) => `'${kind.replace(/'/g, "''")}'`).join(', ');
    const words = `websearch_to_tsquery('simple', $${at + 1})`;
    const eventWords = `work_session_event_search_vector(e."kind", e."payload")`;

    // Log entries through IDX_work_session_event_search, names through
    // IDX_work_session_name_search (`AddSessionSearch`); each repeats its
    // index's expression and predicate exactly. Every hit is ranked within its
    // session, each session is kept for its best hit, and only the best
    // few of a kept session come back.
    const rows: SearchedRow[] = await this.repository.manager.query(
      `WITH hits AS (
         SELECT e."sessionId", e."kind", e."payload", NULL::varchar AS "name",
                e."occurredAt" AS "at", e."seq", ts_rank(${eventWords}, ${words}) AS "rank"
           FROM "work_session_event" e
          WHERE e."kind" IN (${kinds})
            AND ${eventWords} @@ ${words}
            AND e."sessionId" IN (${sessions})
            ${eventSince}
         UNION ALL
         SELECT s."id", '${SESSION_NAME_HIT}', NULL::jsonb, s."name",
                COALESCE(s."lastEventAt", s."createdAt"), NULL::integer,
                ts_rank(to_tsvector('simple', s."name"), ${words})
           FROM "work_session" s
          WHERE to_tsvector('simple', s."name") @@ ${words}
            AND s."id" IN (${sessions})
            ${nameSince}
       ),
       ranked AS (
         SELECT h.*, row_number() OVER (
                  PARTITION BY h."sessionId"
                  ORDER BY h."rank" DESC, h."at" DESC, h."seq" DESC NULLS LAST
                ) AS "place"
           FROM hits h
       ),
       best AS (
         SELECT r."sessionId", r."rank", r."at" FROM ranked r
          WHERE r."place" = 1
          ORDER BY r."rank" DESC, r."at" DESC, r."sessionId"
          LIMIT $${at + 2}
       )
       SELECT r."sessionId", r."kind", r."payload", r."name", r."at"
         FROM ranked r JOIN best b ON b."sessionId" = r."sessionId"
        WHERE r."place" <= $${at + 3}
        ORDER BY b."rank" DESC, b."at" DESC, b."sessionId", r."place"`,
      values,
    );
    const groups = groupSessionHits(rows.map((row) => WorkSessionEventMapper.searchRowOf(row)));
    if (groups.length === 0) return [];

    const ids = groups.map((group) => group.sessionId);
    const records = await this.scopedQuery(scope)
      .andWhere('session.id IN (:...ids)', { ids })
      .getMany();
    const loaded = new Map(
      (await this.withCheckoutsAll(records)).map((session) => [session.id, session]),
    );
    return groups.flatMap((group) => {
      const session = loaded.get(group.sessionId);
      return session ? [{ session, hits: group.hits }] : [];
    });
  }

  async findOneById(scope: AccessScope, id: string): Promise<Option<WorkSessionEntity>> {
    const record = await this.scopedQuery(scope).andWhere('session.id = :id', { id }).getOne();
    return this.withCheckouts(record);
  }

  async hasCloudSessionFor(scope: AccessScope, cloudId: string): Promise<boolean> {
    // IDX_work_session_cloud_id, whatever the state.
    const found = await this.scopedQuery(scope)
      .andWhere(`session.place = 'cloud'`)
      .andWhere('session.agentSessionId = :cloudId', { cloudId })
      .getExists();
    return found;
  }

  async findCloudByCloudIds(
    scope: AccessScope,
    cloudIds: readonly string[],
  ): Promise<WorkSessionEntity[]> {
    if (cloudIds.length === 0) return [];
    const records = await this.scopedQuery(scope)
      .andWhere(`session.place = 'cloud'`)
      .andWhere('session.agentSessionId IN (:...cloudIds)', { cloudIds })
      .andWhere('session.state <> :closed', { closed: CLOSED_SESSION_STATE })
      .getMany();
    return this.withCheckoutsAll(records);
  }

  async findOneByIdempotencyKey(
    scope: AccessScope,
    key: string,
  ): Promise<Option<WorkSessionEntity>> {
    const record = await this.scopedQuery(scope)
      .andWhere('session.idempotencyKey = :key', { key })
      .getOne();
    return this.withCheckouts(record);
  }

  async findFirstPrompt(session: WorkSessionEntity): Promise<Omit<HostSessionRow, 'session'>> {
    const first = (await this.log.findFirstPrompts([session.id])).get(session.id);
    return {
      ...(first ? { prompt: first.prompt } : {}),
      ...(first?.images.length ? { images: first.images } : {}),
    };
  }

  async findOneByIdForMachine(id: string): Promise<Option<WorkSessionEntity>> {
    const record = await this.unscopedQuery(
      'a runner reports about a session on the host it proved it is; there is no person on the request to scope by, and the caller checks the session belongs to that host',
    )
      .where('session.id = :id', { id })
      .getOne();
    return this.withCheckouts(record);
  }

  async findAttachTargetForMachine(id: string): Promise<Option<SessionAttachRow>> {
    const record = await this.unscopedQuery(
      'an attachment is checked against the access its opener holds on the host, by the caller; this read only says where the session runs and whether it still does',
    )
      .select([
        'session.id',
        'session.organizationId',
        'session.hostId',
        'session.state',
        'session.stoppedAt',
      ])
      .where('session.id = :id', { id })
      .getOne();
    if (!record) return None;
    const { organizationId, hostId, state, stoppedAt } = record;
    return Some({ id: record.id, organizationId, hostId, state, stoppedAt });
  }

  async findUnresolvedForHostForMachine(hostId: HostId): Promise<HostSessionRow[]> {
    const records = await this.unscopedQuery(
      "the link reconciles a host's hello against what this host should hold; the host proved who it is with a signature and there is no person on the frame",
    )
      .where('session.hostId = :hostId', { hostId })
      .andWhere('session.state IN (:...states)', { states: HELD_SESSION_STATES })
      .orderBy('session.createdAt', 'ASC')
      .getMany();
    if (records.length === 0) return [];

    const ids = records.map((record) => record.id);
    // Only a session still starting is launched again, with its first task.
    const starting = records.filter((record) => record.state === 'starting');
    const [checkouts, firstPrompts] = await Promise.all([
      this.checkouts.findForSessions(ids),
      this.log.findFirstPrompts(starting.map((record) => record.id)),
    ]);
    return records.flatMap((record) => {
      const first = firstPrompts.get(record.id);
      return [
        {
          session: this.mapper.toDomain(record, checkouts.get(record.id) ?? []),
          ...(first ? { prompt: first.prompt } : {}),
          ...(first?.images.length ? { images: first.images } : {}),
        },
      ];
    });
  }

  async findStoppedToSettleForMachine(
    hostId: HostId,
    heldSessionIds: readonly SessionId[],
  ): Promise<WorkSessionEntity[]> {
    const records = await this.unscopedQuery(
      'a heartbeat settles what its host runs against what reads stopped; the host proved who it is with a signature and there is no person on the frame',
    )
      .where('session.hostId = :hostId', { hostId })
      // The states spelled as the hello's read spells them, so it is the same index.
      .andWhere('session.state IN (:...states)', { states: HELD_SESSION_STATES })
      .andWhere(
        `(session.stopOwedSince IS NOT NULL OR
          (session.state = 'open' AND session.stoppedAt IS NOT NULL AND session.id = ANY(:held)))`,
        { held: [...heldSessionIds] },
      )
      .orderBy('session.createdAt', 'ASC')
      .getMany();
    if (records.length === 0) return [];
    const checkouts = await this.checkouts.findForSessions(records.map((record) => record.id));
    return records.map((record) => this.mapper.toDomain(record, checkouts.get(record.id) ?? []));
  }

  findRunningOnHostForSystem(hostId: HostId): AsyncIterable<WorkSessionEntity[]> {
    return this.inBatches(
      this.running(
        'a removed host stops whatever runs on it, and there is no person on a domain event to scope by',
      ).andWhere('session.hostId = :hostId', { hostId }),
    );
  }

  findUnresolvedOnHostForSystem(hostId: HostId): AsyncIterable<WorkSessionEntity[]> {
    return this.inBatches(
      this.unscopedQuery(
        'a host removed with a clean-up closes every session on it, and there is no person on a domain event to scope by',
      )
        .where('session.hostId = :hostId', { hostId })
        .andWhere('session.state <> :closed', { closed: CLOSED_SESSION_STATE }),
    );
  }

  findWatchingPullForSystem(
    organizationId: OrganizationId,
    githubRepoId: string,
    number: number,
  ): AsyncIterable<WorkSessionEntity[]> {
    return this.inBatches(
      this.unscopedQuery(
        'a GitHub event wakes the sessions that watch its pull request, and a webhook has no person to scope by',
      )
        .where('session.organizationId = :organizationId', { organizationId })
        .andWhere(`session.watchedPulls <> '[]'::jsonb`)
        .andWhere('session.watchedPulls @> :pull::jsonb', {
          pull: JSON.stringify([{ githubRepoId, number }]),
        })
        .andWhere('session.state = :open', { open: 'open' })
        .andWhere('session.stoppedAt IS NULL'),
    );
  }

  async findBotsOnBranchForSystem(
    organizationId: OrganizationId,
    repository: { githubRepoId: string; repositoryFullName: string; branch: string },
  ): Promise<string[]> {
    const { githubRepoId, repositoryFullName, branch } = repository;
    const reason =
      'a routine woken by a GitHub event asks whether its own bot started the branch, and a webhook has no person to scope by';
    const onCheckout: Promise<{ botId: BotId }[]> = this.unscopedQuery(reason)
      .innerJoin(
        SessionCheckoutOrmEntity,
        'checkout',
        'checkout.sessionId = session.id AND checkout.organizationId = session.organizationId',
      )
      .where('session.organizationId = :organizationId', { organizationId })
      .andWhere('session.botId IS NOT NULL')
      .andWhere('checkout.githubRepoId = :githubRepoId', { githubRepoId })
      .andWhere('checkout.branch = :branch', { branch })
      .select('session.botId', 'botId')
      .distinct(true)
      .getRawMany();
    // A cloud run names its repository the one way a plan writes it,
    // `https://github.com/<owner>/<name>`; GitHub compares names case-blind.
    const onCloudRun: Promise<{ botId: BotId }[]> = this.unscopedQuery(reason)
      .innerJoin(
        SessionCloudRunOrmEntity,
        'run',
        'run.sessionId = session.id AND run.organizationId = session.organizationId',
      )
      .where('session.organizationId = :organizationId', { organizationId })
      .andWhere('session.botId IS NOT NULL')
      .andWhere('run.branch = :branch', { branch })
      .andWhere('lower(run.repositoryUrl) = lower(:url)', {
        url: `https://github.com/${repositoryFullName}`,
      })
      .select('session.botId', 'botId')
      .distinct(true)
      .getRawMany();
    const started = await Promise.all([onCheckout, onCloudRun]);
    return [...new Set(started.flat().map((row) => row.botId))];
  }

  async countRunningByHost(hostIds: readonly HostId[]): Promise<Map<string, number>> {
    if (hostIds.length === 0) return new Map();
    const rows: { hostId: HostId; count: string }[] = await this.running(
      'the hosts were read under the caller’s scope already, and this returns a count per host rather than a row',
    )
      .andWhere('session.hostId IN (:...hostIds)', { hostIds: [...hostIds] })
      .select('session.hostId', 'hostId')
      .addSelect('COUNT(*)', 'count')
      .groupBy('session.hostId')
      .getRawMany();
    return new Map(rows.map((row) => [row.hostId, Number(row.count)]));
  }

  async countRunningChildrenForMachine(parentSessionId: SessionId): Promise<number> {
    return this.running('a host asking for a child proved the parent runs on it; this is a count')
      .andWhere('session.parentSessionId = :parentSessionId', { parentSessionId })
      .getCount();
  }

  async namesUserOutside(
    userId: UserId,
    organizationIds: readonly OrganizationId[],
  ): Promise<boolean> {
    const [row]: { held: boolean }[] = await this.dataSource.query(
      `SELECT EXISTS (
         SELECT 1 FROM "work_session"
          WHERE ("createdByUserId" = $1
                 OR "hostId" IN (SELECT "id" FROM "host" WHERE "ownerUserId" = $1))
            AND NOT ("organizationId" = ANY($2::uuid[]))
       ) AS "held"`,
      [userId, organizationIds],
    );
    return row.held;
  }

  async eraseWorkspace(organizationId: OrganizationId): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      // The locks the writers take, in their order and in id order: the projects
      // a create or a move holds `FOR SHARE`, then the rows an append holds.
      await manager.query(
        `SELECT "id" FROM "project" WHERE "organizationId" = $1 ORDER BY "id" FOR UPDATE`,
        [organizationId],
      );
      await manager.query(
        `SELECT "id" FROM "work_session" WHERE "organizationId" = $1 ORDER BY "id" FOR UPDATE`,
        [organizationId],
      );
      // Children first: the log and the checkouts refuse to lose their session.
      await this.log.deleteForOrganization(manager, organizationId);
      await this.checkouts.deleteForOrganization(manager, organizationId);
      await manager.delete(WorkSessionOrmEntity, { organizationId });
    });
  }

  findEvents(
    session: WorkSessionEntity,
    afterSeq: number | undefined,
    limit: number,
  ): Promise<SessionEventPage> {
    return this.log.findPage(session.id, afterSeq, limit);
  }

  findConversationNameMark(session: WorkSessionEntity): Promise<Option<ConversationMark>> {
    return this.log.findConversationNameMark(session.id);
  }

  findLatestEvents(session: WorkSessionEntity, limit: number): Promise<WorkSessionEventEntity[]> {
    return this.log.findLatest(session.id, limit);
  }

  async findRecentFolders(
    scope: AccessScope,
    hostId: HostId,
    userId: UserId,
    limit: number,
  ): Promise<RecentFolder[]> {
    const rows: unknown[] = await this.scopedQuery(scope)
      .andWhere('session.hostId = :hostId', { hostId })
      .andWhere('session.createdByUserId = :userId', { userId })
      .andWhere(`session.place = 'folder'`)
      .select('session.folderPath', 'path')
      .addSelect('MAX(session.createdAt)', 'lastUsedAt')
      .groupBy('session.folderPath')
      .orderBy('"lastUsedAt"', 'DESC')
      .addOrderBy('session.folderPath', 'ASC')
      .limit(limit)
      .getRawMany();
    return rows.map((row) => HostFoldersMapper.recentFolderOf(row));
  }

  async countUnresolvedForProject(scope: AccessScope, projectId: ProjectId): Promise<number> {
    return this.scopedQuery(scope)
      .andWhere('session.projectId = :projectId', { projectId })
      .andWhere('session.state <> :closed', { closed: CLOSED_SESSION_STATE })
      .getCount();
  }

  /**
   * The append itself, inside whatever transaction the caller owns: the lock, the
   * rows, the fold, the row update and the outbox entries the fold owes.
   */
  private async appendWithin(
    manager: EntityManager,
    session: WorkSessionEntity,
    events: NewSessionEvent[],
  ): Promise<SessionAppendOutcome> {
    const locked = await this.lock(manager, session.id);
    if (!locked) {
      const detail = 'The session was deleted before its log could be written.';
      throw new SessionNotFoundError({ detail, extensions: { sessionId: session.id } });
    }
    // Fold onto the **locked row**, not the instance the caller loaded: see
    // `reseatFold`.
    session.reseatFold(this.mapper.foldOf(locked));
    return this.appendLocked(manager, session, events);
  }

  /** `SELECT … FOR UPDATE` on the session row; null when there is no such row. */
  private async lock(
    manager: EntityManager,
    sessionId: SessionId,
  ): Promise<WorkSessionOrmEntity | null> {
    const locked: WorkSessionOrmEntity[] = await manager.query(
      `SELECT * FROM "work_session" WHERE "id" = $1 FOR UPDATE`,
      [sessionId],
    );
    return locked[0] ?? null;
  }

  /** The latest turn is folded like the row, so it is read under the same lock. */
  private async reseatLatestTurn(manager: EntityManager, session: WorkSessionEntity) {
    session.reseatLatestTurn(await this.turns.findLatest(manager, session.id));
  }

  /**
   * Everything after the lock, for an aggregate whose fold is the locked row's:
   * the latest turn, the one `INSERT` for the batch, the fold over what landed,
   * the row update, the turns and the outbox.
   */
  private async appendLocked(
    manager: EntityManager,
    session: WorkSessionEntity,
    events: NewSessionEvent[],
  ): Promise<SessionAppendOutcome> {
    const rejected: SessionAppendOutcome['rejected'] = [];

    await this.reseatLatestTurn(manager, session);

    const candidates = events.filter((event) => {
      if (payloadBytes(event.payload) <= SESSION_EVENT_PAYLOAD_MAX_BYTES) return true;
      rejected.push({
        idempotencyKey: event.idempotencyKey,
        reason: `payload is over ${SESSION_EVENT_PAYLOAD_MAX_BYTES} bytes`,
      });
      return false;
    });
    // A key twice in one batch lands once, as its first occurrence: the statement
    // below must not conflict with itself, and the second copy is "already
    // durable" to its writer like any replay.
    const seen = new Set<string>();
    const fresh = candidates.filter((event) => {
      if (seen.has(event.idempotencyKey)) return false;
      seen.add(event.idempotencyKey);
      return true;
    });
    // Every key not refused is accepted, landed now or earlier: see
    // `SessionAppendOutcome`.
    const accepted = candidates.map((event) => event.idempotencyKey);

    const now = this.clock.now().toDate();
    const appended =
      fresh.length > 0 ? await this.log.insertBatch(manager, session.id, fresh, now) : [];
    session.recordEvents(appended);

    if (appended.length > 0) {
      // **Every column the fold projects**, and nothing else: each field of
      // `SessionFold`. The list is spelled by hand, so a field missing here is a
      // column the fold silently stops maintaining, and the row becomes a second
      // truth.
      const record = this.mapper.toPersistence(session);
      await manager.query(
        `UPDATE "work_session"
            SET "state" = $2, "stateSeq" = $3, "agentSessionId" = $4, "lastEventAt" = $5,
                "stoppedAt" = $6, "name" = $7, "nameSource" = $8, "cwdCheckoutId" = $9,
                "lastObservedState" = $10, "observedSince" = $11,
                "reportHash" = $12, "ackedReportHash" = $13,
                "launchModel" = $14, "launchPermission" = $15, "launchEffort" = $16,
                "projectId" = $17,
                "closeRequestedAt" = $18, "closeAcceptsUnpushedWork" = $19,
                "closeRefusalCode" = $20, "closeRefusalDetail" = $21,
                "pendingDecision" = $22::jsonb, "launchEnvironment" = $23,
                "agentReport" = $24::jsonb, "notice" = $25::jsonb,
                "watchedPulls" = $26::jsonb, "sharedFiles" = $27::jsonb,
                "launchTeleport" = $28, "hidden" = $29, "reportAt" = $30,
                "lastActivityAt" = $31, "lastActivitySeq" = $32,
                "launchRemoteProject" = $33, "stopOwedSince" = $34,
                "updatedAt" = now()
          WHERE "id" = $1`,
        [
          record.id,
          record.state,
          record.stateSeq,
          record.agentSessionId,
          record.lastEventAt,
          record.stoppedAt,
          record.name,
          record.nameSource,
          record.cwdCheckoutId,
          record.lastObservedState,
          record.observedSince,
          record.reportHash,
          record.ackedReportHash,
          record.launchModel,
          record.launchPermission,
          record.launchEffort,
          record.projectId,
          record.closeRequestedAt,
          record.closeAcceptsUnpushedWork,
          record.closeRefusalCode,
          record.closeRefusalDetail,
          record.pendingDecision === null ? null : JSON.stringify(record.pendingDecision),
          record.launchEnvironment,
          record.agentReport === null ? null : JSON.stringify(record.agentReport),
          record.notice === null ? null : JSON.stringify(record.notice),
          JSON.stringify(record.watchedPulls ?? []),
          JSON.stringify(record.sharedFiles ?? []),
          record.launchTeleport,
          record.hidden,
          record.reportAt,
          record.lastActivityAt,
          record.lastActivitySeq,
          record.launchRemoteProject,
          record.stopOwedSince,
        ],
      );
      await this.turns.writeChanged(manager, session);
      await this.outbox.stageEvents(manager, session.domainEvents);
    }

    return { accepted, rejected, appended };
  }

  /** A page of rows with the sort key each was selected with, in the query's order. */
  private async pageOf(
    query: SelectQueryBuilder<WorkSessionOrmEntity>,
  ): Promise<{ record: WorkSessionOrmEntity; sortKey: string }[]> {
    const { entities, raw } = await query.getRawAndEntities<{
      session_id: string;
      sortKey: string;
    }>();
    const keys = new Map(raw.map((row) => [row.session_id, row.sortKey]));
    return entities.map((record) => ({ record, sortKey: keys.get(record.id) ?? '' }));
  }

  /**
   * The sessions `query` matches with their checkouts, oldest first, a batch at a
   * time. Each batch starts after the last row of the one before, so what the
   * caller writes to a batch it was given neither skips nor repeats a session.
   */
  private async *inBatches(
    query: SelectQueryBuilder<WorkSessionOrmEntity>,
  ): AsyncGenerator<WorkSessionEntity[]> {
    applySort(query, 'oldest');
    query.addSelect(`(${SORT_KEYS.oldest.expression})::text`, 'sortKey').limit(SYSTEM_BATCH + 1);
    let cursor: KeysetCursor | null = null;
    do {
      const next = query.clone();
      if (cursor) {
        const after = keysetAfter(keysetOrderOf('oldest'), cursor);
        next.andWhere(after.sql, after.params);
      }
      const page: KeysetPage<{ record: WorkSessionOrmEntity }> = keysetPage(
        await this.pageOf(next),
        SYSTEM_BATCH,
        (row) => ({ key: row.sortKey, id: row.record.id }),
      );
      if (page.items.length === 0) return;
      const records = page.items.map((row) => row.record);
      const checkouts = await this.checkouts.findForSessions(records.map((record) => record.id));
      yield records.map((record) => this.mapper.toDomain(record, checkouts.get(record.id) ?? []));
      cursor = page.next;
    } while (cursor);
  }

  /**
   * The sessions with their members: checkouts, a cloud session's run, and
   * its latest turn, which a fold re-reads under the row lock but a read
   * takes from here (a bot's wake and its looks decide from it).
   */
  private async withCheckoutsAll(records: WorkSessionOrmEntity[]): Promise<WorkSessionEntity[]> {
    const ids = records.map((record) => record.id);
    const [checkouts, runs, turns] = await Promise.all([
      this.checkouts.findForSessions(ids),
      this.cloudRuns.findForSessions(records),
      this.turns.findLatestForSessions(this.repository.manager, ids),
    ]);
    return records.map((record) => {
      const session = this.mapper.toDomain(
        record,
        checkouts.get(record.id) ?? [],
        runs.get(record.id) ?? null,
      );
      session.reseatLatestTurn(turns.get(record.id) ?? null);
      return session;
    });
  }

  private async withCheckouts(
    record: WorkSessionOrmEntity | null,
  ): Promise<Option<WorkSessionEntity>> {
    if (!record) return None as Option<WorkSessionEntity>;
    const [session] = await this.withCheckoutsAll([record]);
    return Some(session);
  }

  private async findOneByKeyUnscoped(
    organizationId: OrganizationId,
    idempotencyKey: string,
  ): Promise<Option<WorkSessionEntity>> {
    const record = await this.unscopedQuery(
      'the retry path of a create: the caller has already been scoped to this workspace by the command that reached here, and the key is only unique within it',
    )
      .where('session.organizationId = :organizationId', { organizationId })
      .andWhere('session.idempotencyKey = :idempotencyKey', { idempotencyKey })
      .getOne();
    return this.withCheckouts(record);
  }

  /**
   * "Running" as the host list and host removal mean it: the agent is up, so
   * the lifecycle is `starting` or `open` and nobody has stopped it. Served by
   * `IDX_work_session_host_state`.
   */
  private running(reason: string) {
    return this.unscopedQuery(reason)
      .where('session.state IN (:...runningStates)', { runningStates: RUNNING_SESSION_STATES })
      .andWhere('session.stoppedAt IS NULL');
  }
}

/** Each field of the session search as SQL over the scoped `session`; `:pattern` and `:unassigned` are bound once. */
const SEARCHED: Record<SessionSearchField, string> = {
  name: 'session.name ILIKE :pattern',
  project: `EXISTS (SELECT 1 FROM "project" "named"
             WHERE "named"."id" = session."projectId"
               AND "named"."organizationId" = session."organizationId"
               AND ("named"."name" ILIKE :pattern OR (:unassigned AND "named"."isUnassigned")))`,
  repository: `EXISTS (SELECT 1 FROM "session_checkout" "matched"
                WHERE "matched"."sessionId" = session.id
                  AND "matched"."repositoryFullName" ILIKE :pattern)`,
};

/**
 * Each order's sort key: the expression, the type its printed text casts back to, and
 * which side of the cursor the next page is on. Both halves of `(key, id)` sort the
 * same way, so one row comparison resumes a walk.
 *
 * No index serves these, deliberately: `lastEventAt` is rewritten by every fold, and
 * an index on it would make every append a non-HOT update of `work_session`. A page is
 * a top-N sort over one workspace's sessions (found by the organization prefix of
 * `UQ_work_session_organization_slug`), a few thousand rows at most, sorted in memory
 * in well under a millisecond.
 */
const SORT_KEYS: Record<
  NonNullable<SessionFilters['sort']>,
  { expression: string; type: 'timestamptz' | 'text'; after: '<' | '>' }
> = {
  recent: {
    expression: 'COALESCE("session"."lastEventAt", "session"."createdAt")',
    type: 'timestamptz',
    after: '<',
  },
  oldest: { expression: '"session"."createdAt"', type: 'timestamptz', after: '>' },
  name: { expression: 'LOWER("session"."name")', type: 'text', after: '>' },
};

/**
 * The list's order. `recent` is last activity first, with sessions nothing has
 * happened in yet by their creation; the id breaks every tie so a page boundary
 * is stable, in the key's own direction (see `SORT_KEYS`). It only orders equal
 * keys, so no caller depends on which way it runs.
 */
function applySort(
  query: SelectQueryBuilder<WorkSessionOrmEntity>,
  sort: NonNullable<SessionFilters['sort']>,
): void {
  const direction = SORT_KEYS[sort].after === '<' ? 'DESC' : 'ASC';
  query.orderBy(SORT_KEYS[sort].expression, direction).addOrderBy('session.id', direction);
}

/** The list's order as a keyset: its key, then the id, both in the key's direction. */
function keysetOrderOf(sort: NonNullable<SessionFilters['sort']>): KeysetOrder {
  const key = SORT_KEYS[sort];
  return {
    key: key.expression,
    keyType: key.type,
    id: '"session"."id"',
    idType: 'uuid',
    direction: key.after === '<' ? 'DESC' : 'ASC',
  };
}

/** The cursor that resumes after the last row of a page; null for an empty one. */
function cursorAfter(
  sort: NonNullable<SessionFilters['sort']>,
  rows: { record: WorkSessionOrmEntity; sortKey: string }[],
): SessionListCursor | null {
  const last = rows[rows.length - 1];
  return last ? { sort, key: last.sortKey, id: last.record.id } : null;
}
