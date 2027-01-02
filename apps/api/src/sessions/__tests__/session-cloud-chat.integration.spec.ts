import { randomUUID } from 'node:crypto';
import { emptyScope } from '@oppenheimer/backend-authz';
import { Duration, systemClock, Time } from '@oppenheimer/backend-core';
import { newId, OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import {
  type HostId,
  type OrganizationId,
  type ProjectId,
  QUEUE_NAMES,
  type SessionId,
  type UserId,
} from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import {
  planOf,
  type SentStatement,
  sentStatements,
} from '../../__tests__/sent-statements.spec-support';
import { DeriveAdoptedCloudSessionNames1796041841720 } from '../database/migrations/1796041841720-DeriveAdoptedCloudSessionNames';
import { SessionCheckoutOrmEntity } from '../database/session-checkout.orm-entity';
import {
  SessionCloudChatRepository,
  WAKE_CLOUD_SESSION_JOB,
} from '../database/session-cloud-chat.repository';
import { SessionCloudLineOrmEntity } from '../database/session-cloud-line.orm-entity';
import { SessionCloudReplyOrmEntity } from '../database/session-cloud-reply.orm-entity';
import { SessionCloudRunOrmEntity } from '../database/session-cloud-run.orm-entity';
import { WorkSessionMapper } from '../database/work-session.mapper';
import { WorkSessionOrmEntity } from '../database/work-session.orm-entity';
import { WorkSessionRepository } from '../database/work-session.repository';
import { WorkSessionEventOrmEntity } from '../database/work-session-event.orm-entity';
import { adoptedCloudEntries, adoptionKey } from '../domain/session-log-entry.factory';
import { SESSION_EVENT_KINDS } from '../domain/session-state.policy';
import { WorkSessionEntity } from '../domain/work-session.entity';

/**
 * A cloud session's replies against the migrations: a reply is kept with its
 * wake staged in the same transaction, and the Stop hook's take and a host's
 * wake claim one reply between them, so it reaches the agent once whichever
 * comes first, and a send the host certainly did not make goes back to the
 * hook. The wake's own decisions (which host, what to hand back) are
 * `wake-cloud-session.command-handler.spec.ts`.
 */
describe('sessions: cloud chat replies (integration)', () => {
  let dataSource: DataSource;
  let chat: SessionCloudChatRepository;
  let sessions: WorkSessionRepository;
  let organizationId: OrganizationId;
  let sessionId: SessionId;
  let authorId: UserId;

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [
        WorkSessionOrmEntity,
        SessionCheckoutOrmEntity,
        WorkSessionEventOrmEntity,
        SessionCloudLineOrmEntity,
        SessionCloudReplyOrmEntity,
        SessionCloudRunOrmEntity,
        OutboxMessageSchema,
      ],
      synchronize: false,
    });
    await dataSource.initialize();
    const outbox = new OutboxService(dataSource);
    sessions = new WorkSessionRepository(
      dataSource.getRepository(WorkSessionOrmEntity),
      dataSource,
      new WorkSessionMapper(),
      outbox,
      systemClock,
    );
    chat = new SessionCloudChatRepository(
      dataSource.getRepository(SessionCloudLineOrmEntity),
      dataSource.getRepository(SessionCloudReplyOrmEntity),
      outbox,
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    organizationId = newId();
    const userId = newId<UserId>();
    authorId = userId;
    const hostId = newId<HostId>();
    const projectId = newId<ProjectId>();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [organizationId, `acme-${organizationId.slice(0, 8)}`],
    );
    await dataSource.query(
      `INSERT INTO "user" ("id", "email", "name", "firstName", "lastName", "emailVerified")
       VALUES ($1, $2, 'Ana', 'Ana', 'Ruiz', true)`,
      [userId, `${userId}@example.com`],
    );
    await dataSource.query(
      `INSERT INTO "host" ("id", "ownerUserId", "name", "publicKey", "publicKeyFingerprint")
       VALUES ($1, $2, 'devbox', 'key', $3)`,
      [hostId, userId, randomUUID()],
    );
    await dataSource.query(
      `INSERT INTO "project" ("id", "organizationId", "name", "slug")
       VALUES ($1, $2, 'acme-web', 'acme-web')`,
      [projectId, organizationId],
    );
    const work = WorkSessionEntity.request({
      organizationId,
      projectId,
      createdByUserId: userId,
      hostId,
      slug: `bold-otter-${randomUUID().slice(0, 6)}`,
      agent: 'claude-code',
      idempotencyKey: null,
    });
    await sessions.createIfUnclaimed(work, [
      {
        idempotencyKey: `session.requested:${randomUUID()}`,
        source: 'api',
        kind: SESSION_EVENT_KINDS.REQUESTED,
        payload: { agent: 'claude-code' },
      },
    ]);
    sessionId = work.id;
  });

  const addReply = (text = 'Now tag the release') =>
    chat.addReply(
      organizationId,
      sessionId,
      authorId,
      text,
      Time.now().add(Duration.seconds(15)).toDate(),
    );

  it('keeps a reply with its wake staged on the outbox for its time', async () => {
    const at = Time.now().add(Duration.seconds(15)).toDate();
    const reply = await chat.addReply(organizationId, sessionId, authorId, 'go', at);
    expect(reply).toMatchObject({ text: 'go', collectedAt: null, deliveredVia: null });
    const staged: { topic: string; eventName: string; payload: unknown; availableAt: Date }[] =
      await dataSource.query(
        `SELECT topic, "eventName", payload, "availableAt" FROM outbox_message WHERE "aggregateId" = $1 AND topic = $2`,
        [sessionId, QUEUE_NAMES.CLOUD_REPLY_WAKES],
      );
    expect(staged).toHaveLength(1);
    expect(staged[0]).toMatchObject({
      topic: QUEUE_NAMES.CLOUD_REPLY_WAKES,
      eventName: WAKE_CLOUD_SESSION_JOB,
      payload: { sessionId, replyId: reply.id },
    });
    const off = Time.fromDate(new Date(staged[0].availableAt)).since(Time.fromDate(at));
    expect(Math.abs(off.toSeconds())).toBeLessThan(1);
  });

  it('gives a reply the hook took nothing for the wake to send', async () => {
    const reply = await addReply();
    expect((await chat.collectReply(sessionId))?.deliveredVia).toBe('hook');
    expect(await chat.claimReplyForHost(sessionId, reply.id)).toBeNull();
  });

  it('gives the hook nothing once the wake has claimed the reply', async () => {
    const reply = await addReply();
    expect((await chat.claimReplyForHost(sessionId, reply.id))?.deliveredVia).toBe('host');
    expect(await chat.collectReply(sessionId)).toBeNull();
    const [held] = await chat.findReplies(organizationId, sessionId, 10);
    expect(held).toMatchObject({ deliveredVia: 'host' });
    expect(held.collectedAt).not.toBeNull();
  });

  it('delivers a reply once when the hook and the wake race for it', async () => {
    for (let round = 0; round < 10; round += 1) {
      const reply = await addReply(`round ${round}`);
      const [byHook, byHost] = await Promise.all([
        chat.collectReply(sessionId),
        chat.claimReplyForHost(sessionId, reply.id),
      ]);
      expect([byHook, byHost].filter(Boolean)).toHaveLength(1);
    }
  });

  it('hands a send the host did not make back to the hook, and leaves the hook’s own alone', async () => {
    const sent = await addReply('first');
    await chat.claimReplyForHost(sessionId, sent.id);
    await chat.releaseHostClaim(sessionId, sent.id);
    expect((await chat.collectReply(sessionId))?.id).toBe(sent.id);

    // A release that comes after the hook took it changes nothing.
    await chat.releaseHostClaim(sessionId, sent.id);
    const [held] = await chat.findReplies(organizationId, sessionId, 10);
    expect(held).toMatchObject({ id: sent.id, deliveredVia: 'hook' });
  });

  it('claims a reply only for its own session', async () => {
    const reply = await addReply();
    expect(await chat.claimReplyForHost(newId(), reply.id)).toBeNull();
  });

  describe('as the browser extension reads and replies', () => {
    let cloudId: SessionId;
    let cloudSessionId: string;

    /** A claude.ai session adopted the way `RecordCloudEventsCommandHandler` does it. */
    const adopt = async (): Promise<{ id: SessionId; cloudId: string }> => {
      const [project]: { id: ProjectId }[] = await dataSource.query(
        `SELECT id FROM "project" WHERE "organizationId" = $1 LIMIT 1`,
        [organizationId],
      );
      const claudeId = `session_${randomUUID().replace(/-/g, '').slice(0, 24)}`;
      const work = WorkSessionEntity.requestCloud({
        id: newId(),
        cloudRun: null,
        organizationId,
        projectId: project.id,
        createdByUserId: authorId,
        slug: `calm-heron-${randomUUID().slice(0, 6)}`,
        agent: 'claude-code',
        name: 'Fix the login page',
        nameSource: 'model',
        idempotencyKey: adoptionKey(claudeId),
      });
      const outcome = await sessions.createIfUnclaimed(
        work,
        adoptedCloudEntries({ userId: authorId, cloudSessionId: claudeId }),
      );
      return { id: outcome.session.id, cloudId: claudeId };
    };

    const entry = (uuid: string, text: string) =>
      JSON.stringify({ type: 'user', uuid, message: { role: 'user', content: text } });

    beforeEach(async () => {
      ({ id: cloudId, cloudId: cloudSessionId } = await adopt());
    });

    it('adopts a claude.ai session once, as a hostless cloud session that knows its claude.ai id', async () => {
      // Breaks if a second batch racing the first adopts the session again, or
      // if the adopted row lacks the id every cloud read finds it by.
      const again = await sessions.createIfUnclaimed(
        WorkSessionEntity.requestCloud({
          id: newId(),
          cloudRun: null,
          organizationId,
          projectId: (
            await dataSource.query(`SELECT "projectId" FROM work_session WHERE id = $1`, [cloudId])
          )[0].projectId,
          createdByUserId: authorId,
          slug: `calm-heron-${randomUUID().slice(0, 6)}`,
          agent: 'claude-code',
          idempotencyKey: adoptionKey(cloudSessionId),
        }),
        adoptedCloudEntries({ userId: authorId, cloudSessionId }),
      );
      expect(again).toMatchObject({ created: false });
      expect(again.session.id).toBe(cloudId);
      const [row]: { hostId: HostId | null; place: string; agentSessionId: string }[] =
        await dataSource.query(
          `SELECT "hostId", place, "agentSessionId" FROM work_session WHERE id = $1`,
          [cloudId],
        );
      expect(row).toEqual({ hostId: null, place: 'cloud', agentSessionId: cloudSessionId });
    });

    it('keeps each event once, in order, and replaces the hook’s copy with the first batch', async () => {
      // The hook got there first: its lines are what the chat read until now.
      expect(await chat.appendLines(organizationId, cloudId, 0, ['{"hook":0}', '{"hook":1}'])).toBe(
        2,
      );
      expect(await chat.findSource(organizationId, cloudId)).toBe('hook');

      const first = [
        { id: 'e1', line: entry('e1', 'Fix the login page') },
        { id: 'e2', line: entry('e2', 'On it') },
        { id: 'e1', line: entry('e1', 'Fix the login page') },
      ];
      // Breaks if a resent or doubled event is stored twice, or the hook's
      // lines stay beside claude.ai's and the chat shows the turn twice.
      expect(await chat.appendEvents(organizationId, cloudId, first, 0)).toBe(2);
      expect(await chat.appendEvents(organizationId, cloudId, first.slice(0, 2), 0)).toBe(0);
      expect(
        await chat.appendEvents(
          organizationId,
          cloudId,
          [
            { id: 'e2', line: entry('e2', 'On it') },
            { id: 'e3', line: entry('e3', 'Also the signup page') },
          ],
          1,
        ),
      ).toBe(1);
      expect(await chat.findSource(organizationId, cloudId)).toBe('browser');
      const lines = await chat.findLines(organizationId, cloudId, 0, 10);
      expect(lines.map((each) => each.seq)).toEqual([0, 1, 2]);
      expect(lines.map((each) => JSON.parse(each.line).uuid)).toEqual(['e1', 'e2', 'e3']);

      // Breaks if the hook, still running in the session, writes its own
      // numbering into lines the extension now owns.
      expect(await chat.appendLines(organizationId, cloudId, 2, ['{"hook":2}', '{"hook":3}'])).toBe(
        0,
      );
      expect(await chat.findLines(organizationId, cloudId, 0, 10)).toHaveLength(3);
    });

    it('keeps each event at its place in the log, whatever order and whichever browser sends it', async () => {
      // Regressions: a log numbered as it arrived opened a long chat on its
      // oldest turns; and a stretch numbered before the whole copy, sent by a
      // second browser over a copy holding the log's start, read 201–400,
      // 1–200, 401.
      const event = (n: number) => ({ id: `e${n}`, line: entry(`e${n}`, `turn ${n}`) });
      const stretch = (from: number, to: number) =>
        Array.from({ length: to - from + 1 }, (_, i) => event(from + i));
      // One browser sent the log's first 200 events (places 0–199).
      expect(await chat.appendEvents(organizationId, cloudId, stretch(1, 200), 0)).toBe(200);
      // Another reads the whole log, 401 events, and sends it newest first.
      expect(await chat.appendEvents(organizationId, cloudId, [event(401)], 400)).toBe(1);
      expect(await chat.appendEvents(organizationId, cloudId, stretch(201, 400), 200)).toBe(200);
      expect(await chat.appendEvents(organizationId, cloudId, stretch(1, 200), 0)).toBe(0);
      // A stretch sent again after a failure adds nothing and moves nothing.
      expect(await chat.appendEvents(organizationId, cloudId, stretch(201, 220), 200)).toBe(0);
      // A running session's next event, sent as the log grows.
      expect(await chat.appendEvents(organizationId, cloudId, [event(402)], 401)).toBe(1);

      const lines = await chat.findLines(organizationId, cloudId, undefined, 1000);
      expect(lines.map((each) => JSON.parse(each.line).uuid)).toEqual(
        stretch(1, 402).map((each) => each.id),
      );
      expect(lines.map((each) => each.seq)).toEqual(Array.from({ length: 402 }, (_, i) => i));
    });

    it('counts the lines below a reader’s place, so a stretch that lands under it shows', async () => {
      const event = (n: number) => ({ id: `e${n}`, line: entry(`e${n}`, `turn ${n}`) });
      // The log's first and newest events, at places 0 and 3: a reader at 4 has read 2.
      expect(await chat.appendEvents(organizationId, cloudId, [event(1)], 0)).toBe(1);
      expect(await chat.appendEvents(organizationId, cloudId, [event(4)], 3)).toBe(1);
      expect(await chat.countLinesBefore(organizationId, cloudId, 4)).toBe(2);
      // Places 1 and 2 land below it: the count moves, the copy's start does not.
      expect(await chat.appendEvents(organizationId, cloudId, [event(2), event(3)], 1)).toBe(2);
      expect(await chat.countLinesBefore(organizationId, cloudId, 4)).toBe(4);
      const lines = await chat.findLines(organizationId, cloudId, undefined, 10);
      expect(lines.map((each) => JSON.parse(each.line).uuid)).toEqual(['e1', 'e2', 'e3', 'e4']);
    });

    it('numbers two batches written at once without a gap or a clash', async () => {
      const batch = (from: number) =>
        Array.from({ length: 20 }, (_, i) => ({
          id: `e${from + i}`,
          line: entry(`e${from + i}`, 'x'),
        }));
      const [a, b] = await Promise.all([
        chat.appendEvents(organizationId, cloudId, batch(0), 0),
        chat.appendEvents(organizationId, cloudId, batch(10), 10),
      ]);
      expect(a + b).toBe(30);
      const seqs = (await chat.findLines(organizationId, cloudId, 0, 100)).map((each) => each.seq);
      expect(seqs).toEqual(Array.from({ length: 30 }, (_, i) => i));
    });

    it('hands the extension its person’s waiting replies in open Claude Code cloud sessions only', async () => {
      const mine = await chat.addReply(
        organizationId,
        cloudId,
        authorId,
        'Also the signup page',
        new Date(),
      );
      // The worktree session of the outer fixture has no claude.ai id: never the extension's.
      await chat.addReply(organizationId, sessionId, authorId, 'not a cloud session', new Date());
      const someoneElse = randomUUID();
      await dataSource.query(
        `INSERT INTO "user" ("id", "email", "name", "firstName", "lastName", "emailVerified")
         VALUES ($1, $2, 'Bo', 'Bo', 'Li', true)`,
        [someoneElse, `${someoneElse}@example.com`],
      );
      await chat.addReply(organizationId, cloudId, someoneElse, 'not yours to post', new Date());

      // Breaks if the extension posts as its person a reply someone else typed,
      // or claims replies for a session it cannot post to.
      const claimed = await chat.claimRepliesForBrowser(organizationId, authorId, 60);
      expect(claimed.map((reply) => [reply.id, reply.cloudSessionId, reply.text])).toEqual([
        [mine.id, cloudSessionId, 'Also the signup page'],
      ]);
      expect(claimed[0].deliveredVia).toBe('browser');
      expect(await chat.claimRepliesForBrowser(organizationId, authorId, 60)).toEqual([]);
      // Breaks if the Stop hook or a host can still deliver it a second time.
      expect(await chat.claimReplyForHost(cloudId, mine.id)).toBeNull();
      expect((await chat.collectReply(cloudId))?.text).toBe('not yours to post');
    });

    // What breaks this: a closed session still found by its claude.ai id, so the
    // extension writes on its log, or posts to it a reply typed before the close.
    it('neither finds nor posts to a session that was closed', async () => {
      const scope = emptyScope(authorId, organizationId);
      const ids = async () =>
        (await sessions.findCloudByCloudIds(scope, [cloudSessionId])).map((work) => work.id);
      await chat.addReply(organizationId, cloudId, authorId, 'Too late', new Date());
      expect(await ids()).toEqual([cloudId]);

      const work = (await sessions.findOneByIdForMachine(cloudId)).unwrap();
      await sessions.appendEvents(work, [
        {
          idempotencyKey: `closed:${randomUUID()}`,
          source: 'api',
          kind: SESSION_EVENT_KINDS.CLOSED,
          payload: {},
        },
      ]);

      expect(await ids()).toEqual([]);
      expect(await chat.claimRepliesForBrowser(organizationId, authorId, 60)).toEqual([]);
    });

    it('hands a reply claude.ai refused back to the hook, and only the extension’s own claim', async () => {
      const reply = await chat.addReply(organizationId, cloudId, authorId, 'retry me', new Date());
      await chat.claimRepliesForBrowser(organizationId, authorId, 60);
      // Breaks if a refused post is lost: it has to wait for the hook again.
      expect(await chat.releaseBrowserClaim(organizationId, authorId, reply.id)).toBe(true);
      expect((await chat.collectReply(cloudId))?.id).toBe(reply.id);
      // Breaks if a late release takes back a reply the hook delivered.
      expect(await chat.releaseBrowserClaim(organizationId, authorId, reply.id)).toBe(false);
      const [held] = await chat.findReplies(organizationId, cloudId, 10);
      expect(held).toMatchObject({ deliveredVia: 'hook' });
    });

    it('gives a reply to one of the extension, the hook and a host when they race for it', async () => {
      for (let round = 0; round < 10; round += 1) {
        const reply = await chat.addReply(
          organizationId,
          cloudId,
          authorId,
          `round ${round}`,
          new Date(),
        );
        const [byBrowser, byHook, byHost] = await Promise.all([
          chat.claimRepliesForBrowser(organizationId, authorId, 60),
          chat.collectReply(cloudId),
          chat.claimReplyForHost(cloudId, reply.id),
        ]);
        expect(
          [byBrowser.length > 0, Boolean(byHook), Boolean(byHost)].filter(Boolean),
        ).toHaveLength(1);
      }
    });

    it('gives a claim the extension never confirmed back to the hook once its lease lapses', async () => {
      const reply = await chat.addReply(
        organizationId,
        cloudId,
        authorId,
        'lost in transit',
        new Date(),
      );
      // A lease already over: the claim's answer was lost, or Chrome stopped the worker.
      await chat.claimRepliesForBrowser(organizationId, authorId, -1);
      // Breaks if the console draws a reply nobody posted as sent, forever.
      const [seen] = await chat.findReplies(organizationId, cloudId, 10);
      expect(seen).toMatchObject({ id: reply.id, collectedAt: null, deliveredVia: null });
      // Breaks if the hook, a host or the extension can never deliver it again.
      expect((await chat.collectReply(cloudId))?.id).toBe(reply.id);
      expect(await chat.confirmBrowserDelivery(organizationId, authorId, reply.id)).toBe(false);
    });

    it('keeps a claim claude.ai took, so nothing delivers it twice', async () => {
      const reply = await chat.addReply(organizationId, cloudId, authorId, 'posted', new Date());
      await chat.claimRepliesForBrowser(organizationId, authorId, 60);
      expect(await chat.confirmBrowserDelivery(organizationId, authorId, reply.id)).toBe(true);
      // Confirmed, its lease is gone: even a claim that would have lapsed stays.
      await dataSource.query(
        `UPDATE session_cloud_reply SET "createdAt" = now() - interval '1 hour' WHERE id = $1`,
        [reply.id],
      );
      expect(await chat.collectReply(cloudId)).toBeNull();
      expect(await chat.claimRepliesForBrowser(organizationId, authorId, 60)).toEqual([]);
      const [seen] = await chat.findReplies(organizationId, cloudId, 10);
      expect(seen).toMatchObject({ id: reply.id, deliveredVia: 'browser' });
    });

    it('stages the wake again for just past a held claim’s lease, and not for a confirmed one', async () => {
      const reply = await chat.addReply(organizationId, cloudId, authorId, 'held', new Date());
      await chat.claimRepliesForBrowser(organizationId, authorId, 60);
      // Breaks if a reply the extension holds and never posts loses its host wake for good.
      const at = await chat.deferWakeWhileLeased(cloudId, reply.id);
      expect(at).not.toBeNull();
      const staged: { availableAt: Date }[] = await dataSource.query(
        `SELECT "availableAt" FROM outbox_message
          WHERE "aggregateId" = $1 AND topic = $2 AND payload->>'replyId' = $3
          ORDER BY "availableAt" DESC LIMIT 1`,
        [cloudId, QUEUE_NAMES.CLOUD_REPLY_WAKES, reply.id],
      );
      expect(new Date(staged[0]?.availableAt ?? 0).getTime()).toBe(at?.getTime());
      // Confirmed, nothing holds it: no wake comes again.
      await chat.confirmBrowserDelivery(organizationId, authorId, reply.id);
      expect(await chat.deferWakeWhileLeased(cloudId, reply.id)).toBeNull();
    });

    it('reads one session’s lines and not another’s of the workspace, from the place asked for', async () => {
      const other = await adopt();
      const events = (...ids: string[]) => ids.map((id) => ({ id, line: entry(id, id) }));
      await chat.appendEvents(organizationId, cloudId, events('e1', 'e2', 'e3'), 0);
      await chat.appendEvents(organizationId, other.id, events('o1'), 0);
      const uuids = (lines: { line: string }[]) => lines.map(({ line }) => JSON.parse(line).uuid);

      expect(uuids(await chat.findLines(organizationId, cloudId, undefined, 10))).toEqual([
        'e1',
        'e2',
        'e3',
      ]);
      expect(uuids(await chat.findLines(organizationId, cloudId, 1, 10))).toEqual(['e2', 'e3']);
      expect(uuids(await chat.findLastLines(organizationId, cloudId, 10))).toEqual([
        'e1',
        'e2',
        'e3',
      ]);
      expect(await chat.countLinesBefore(organizationId, cloudId, 2)).toBe(2);
    });

    // What breaks this: a read by the session's id alone, which answers another
    // workspace's chat to whoever learns the id.
    it('answers nothing of a chat to another workspace', async () => {
      await chat.appendEvents(organizationId, cloudId, [{ id: 'e1', line: entry('e1', 'x') }], 0);
      const elsewhere = newId<OrganizationId>();

      expect(await chat.findSource(elsewhere, cloudId)).not.toBe('browser');
      expect(await chat.findSource(organizationId, newId())).not.toBe('browser');
      expect(await chat.findLines(elsewhere, cloudId, undefined, 10)).toEqual([]);
      expect(await chat.findLines(elsewhere, cloudId, 0, 10)).toEqual([]);
      expect(await chat.findLastLines(elsewhere, cloudId, 10)).toEqual([]);
      expect(await chat.countLinesBefore(elsewhere, cloudId, 10)).toBe(0);
      expect(await chat.countLinesBefore(organizationId, cloudId, 10)).toBe(1);
    });

    it('reads the end of a chat, in order, and how far it has gone', async () => {
      await chat.appendLines(
        organizationId,
        cloudId,
        0,
        Array.from({ length: 12 }, (_, index) => `{"n":${index}}`),
      );
      // Breaks if the namer reads the chat's start for its end, or its last lines out of order.
      const last = await chat.findLastLines(organizationId, cloudId, 3);
      expect(last).toEqual([
        { seq: 9, line: '{"n":9}' },
        { seq: 10, line: '{"n":10}' },
        { seq: 11, line: '{"n":11}' },
      ]);
    });

    it('finds the mark of the latest title from the conversation, past a person’s rename', async () => {
      const work = (await sessions.findOneByIdForMachine(cloudId)).unwrap();
      expect((await sessions.findConversationNameMark(work)).isNone()).toBe(true);
      const named = (key: string, payload: Record<string, unknown>) => ({
        idempotencyKey: key,
        source: 'api' as const,
        kind: SESSION_EVENT_KINDS.NAMED,
        payload,
      });
      await sessions.appendEvents(work, [
        named('n1', { name: 'One', source: 'conversation', extent: 10, conversation: null }),
        named('n2', { name: 'Two', source: 'conversation', extent: 25, conversation: null }),
        named('n3', { name: 'Mine' }),
      ]);
      // Breaks if the mark is read off the first title, or off a name the person typed.
      expect((await sessions.findConversationNameMark(work)).unwrap()).toEqual({
        extent: 25,
        conversation: null,
      });
      // Breaks if the read, asked after every answer, walks the session's whole log.
      const [read] = await sentStatements(() => sessions.findConversationNameMark(work));
      expect(read?.sql).toMatch(/LIMIT 1$/);
      expect(await planOf(dataSource, read as SentStatement)).toContain(
        'IDX_work_session_event_named',
      );
    });

    it('writes a conversation title only past the newest one, and never over a person’s name', async () => {
      const work = (await sessions.findOneByIdForMachine(cloudId)).unwrap();
      const title = (name: string, extent: number) => ({
        event: {
          idempotencyKey: `title-${name}`,
          source: 'api' as const,
          kind: SESSION_EVENT_KINDS.NAMED,
          payload: { name, source: 'conversation', extent, conversation: null },
        },
        mark: { extent, conversation: null },
      });
      const write = ({ event, mark }: ReturnType<typeof title>) =>
        sessions.appendConversationName(work, event, mark);
      const nameNow = async () =>
        (
          await dataSource.query(`SELECT name, "nameSource" FROM work_session WHERE id = $1`, [
            cloudId,
          ])
        )[0];

      expect(await write(title('Level three', 9))).toBe(true);
      // Breaks if an answer that comes back after a newer title (another
      // replica's) puts the older title and its mark back.
      expect(await write(title('Late level two', 5))).toBe(false);
      expect(await write(title('Also level three', 12))).toBe(false);
      expect(await nameNow()).toEqual({ name: 'Level three', nameSource: 'conversation' });
      expect(await write(title('Level four', 16))).toBe(true);

      await sessions.appendEvents(work, [
        {
          idempotencyKey: 'person',
          source: 'api',
          kind: SESSION_EVENT_KINDS.NAMED,
          payload: { name: 'Mine' },
        },
      ]);
      // Breaks if a title the model was thinking about lands over a name the person typed.
      expect(await write(title('Level five', 40))).toBe(false);
      expect(await nameNow()).toEqual({ name: 'Mine', nameSource: 'user' });
    });

    it('moves an adopted session’s title to a model’s, and leaves one the person renamed', async () => {
      const renamed = await adopt();
      await dataSource.query(
        `UPDATE work_session SET "nameSource" = 'user' WHERE id = ANY($1::uuid[])`,
        [[cloudId, renamed.id]],
      );
      await dataSource.query(
        `INSERT INTO work_session_event ("sessionId", seq, "idempotencyKey", source, kind, payload, "occurredAt")
         VALUES ($1, 99, 'rename', 'api', 'session.named', '{"name":"Mine"}', now())`,
        [renamed.id],
      );
      const runner = dataSource.createQueryRunner();
      try {
        await new DeriveAdoptedCloudSessionNames1796041841720().up(runner);
      } finally {
        await runner.release();
      }
      const rows: { id: string; nameSource: string }[] = await dataSource.query(
        `SELECT id, "nameSource" FROM work_session WHERE id = ANY($1::uuid[])`,
        [[cloudId, renamed.id]],
      );
      // Breaks if an adopted claude.ai title stays locked as a person's, or a
      // name the person typed here becomes one the namer may replace.
      expect(Object.fromEntries(rows.map((r) => [r.id, r.nameSource]))).toEqual({
        [cloudId]: 'model',
        [renamed.id]: 'user',
      });
    });
  });
});
