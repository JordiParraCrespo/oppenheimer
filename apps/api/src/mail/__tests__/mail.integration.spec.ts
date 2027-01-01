import { randomUUID } from 'node:crypto';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { Duration, systemClock } from '@oppenheimer/backend-core';
import { newId, OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import {
  GMAIL_ACCOUNTS_MAX,
  type MailPlan,
  type OrganizationId,
  type UserId,
} from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { GmailConnectionMapper } from '../database/gmail-connection.mapper';
import { GmailConnectionOrmEntity } from '../database/gmail-connection.orm-entity';
import { GmailConnectionRepository } from '../database/gmail-connection.repository';
import { GmailWatchCheckOrmEntity } from '../database/gmail-watch-check.orm-entity';
import { MailSendMapper } from '../database/mail-send.mapper';
import { MailSendOrmEntity } from '../database/mail-send.orm-entity';
import { MailSendRepository } from '../database/mail-send.repository';
import { GmailConnectionEntity } from '../domain/gmail-connection.entity';
import { MailSendEntity } from '../domain/mail-send.entity';

/**
 * Mail's one table against a real Postgres, built by the migrations: a Gmail
 * connection is read only by its owner, even by a workspace owner who can
 * read every row of the workspace; one Google account is one row per person;
 * and the connection goes with the person. A send is claimed once per
 * approval, two racing claims see one winner, and the daily count takes what
 * went and what is going but not what failed; the record outlives the
 * account it went from.
 */
describe('mail (integration)', () => {
  let dataSource: DataSource;
  let connections: GmailConnectionRepository;
  let sends: MailSendRepository;
  let organizationId: OrganizationId;
  let ana: UserId;
  let ben: UserId;

  const scopeOf = (user: UserId, bypass = false): AccessScope => ({
    userId: user,
    organizationId,
    teamIds: [],
    grants: new Map(),
    bypass,
  });

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [
        GmailConnectionOrmEntity,
        GmailWatchCheckOrmEntity,
        MailSendOrmEntity,
        OutboxMessageSchema,
      ],
      synchronize: false,
    });
    await dataSource.initialize();
    connections = new GmailConnectionRepository(
      dataSource.getRepository(GmailConnectionOrmEntity),
      new GmailConnectionMapper(),
      new OutboxService(dataSource),
    );
    sends = new MailSendRepository(
      dataSource.getRepository(MailSendOrmEntity),
      new MailSendMapper(),
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  async function insertUser(): Promise<UserId> {
    const id = newId<UserId>();
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName") VALUES ($1, 'Ana', $2, 'Ana', 'Díaz')`,
      [id, `${id}@example.com`],
    );
    return id;
  }

  beforeEach(async () => {
    organizationId = newId();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [organizationId, `acme-${organizationId.slice(0, 8)}`],
    );
    ana = await insertUser();
    ben = await insertUser();
  });

  const connection = (userId: UserId, googleSubject = 'sub-1') =>
    GmailConnectionEntity.connect({
      organizationId,
      userId,
      googleSubject,
      accountEmail: 'ana@gmail.test',
      label: 'Personal',
      refreshTokenSealed: Buffer.from('sealed'),
      scopes: ['https://www.googleapis.com/auth/gmail.modify'],
    });

  it('reads a connection only for its owner, a workspace-wide reader included', async () => {
    const mine = connection(ana);
    await connections.insert(mine, GMAIL_ACCOUNTS_MAX);

    await expect(connections.findAllOwn(scopeOf(ana))).resolves.toHaveLength(1);
    await expect(connections.findAllOwn(scopeOf(ben, true))).resolves.toEqual([]);
    expect((await connections.findOwnById(scopeOf(ben, true), mine.id)).isNone()).toBe(true);
  });

  it('keeps one row per Google account per person, and lets another person hold the same account', async () => {
    await connections.insert(connection(ana), GMAIL_ACCOUNTS_MAX);

    await expect(connections.insert(connection(ana), GMAIL_ACCOUNTS_MAX)).resolves.toBe('taken');
    await expect(connections.findAllOwn(scopeOf(ana))).resolves.toHaveLength(1);
    await expect(connections.insert(connection(ben), GMAIL_ACCOUNTS_MAX)).resolves.toBe('inserted');
    // Nor does the account she holds in one workspace take its place in another.
    const elsewhere = newId<OrganizationId>();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Other', $2)`,
      [elsewhere, `other-${elsewhere.slice(0, 8)}`],
    );
    organizationId = elsewhere;
    await expect(connections.insert(connection(ana), 1)).resolves.toBe('inserted');
  });

  // What breaks this: accounts counted before one is added, so several connected
  // at once all find room; or a full person told so of an account they hold.
  it('adds a person’s accounts one at a time, so those added at once never pass the limit', async () => {
    const outcomes = await Promise.all(
      Array.from({ length: 5 }, (_, n) => connections.insert(connection(ana, `sub-${n}`), 2)),
    );
    expect(outcomes.filter((outcome) => outcome === 'inserted')).toHaveLength(2);
    expect(outcomes.filter((outcome) => outcome === 'limit_reached')).toHaveLength(3);
    const [held] = await connections.findAllOwn(scopeOf(ana));
    await expect(connections.insert(connection(ana, held.googleSubject), 2)).resolves.toBe('taken');
    // A full person takes no room from anyone else.
    await expect(connections.insert(connection(ben), 2)).resolves.toBe('inserted');
  });

  it('moves the history mark only from the mark it was read with, so of two overlapping polls one moves it', async () => {
    const account = connection(ana, 'sub-history');
    await connections.insert(account, GMAIL_ACCOUNTS_MAX);
    const [first, second] = await connections
      .findManyForSystem([account.id])
      .then((found) => [found[0], found[0]]);

    await expect(connections.markHistory(first, '100')).resolves.toBe(true);
    // The other poll read the account before the first moved it: it moves nothing.
    await expect(connections.markHistory(second, '120')).resolves.toBe(false);
    const [now] = await connections.findManyForSystem([account.id]);
    expect(now.historyId).toBe('100');
    await expect(connections.markHistory(now, '130')).resolves.toBe(true);
  });

  it('writes a rename and a revoke, and the grant goes with the person', async () => {
    const mine = connection(ana);
    await connections.insert(mine, GMAIL_ACCOUNTS_MAX);
    mine.rename('Work', new Date());
    await connections.saveLabel(mine);
    await connections.markRevoked(mine);

    const [read] = await connections.findAllOwn(scopeOf(ana));
    expect(read).toMatchObject({ label: 'Work', status: 'revoked' });

    await dataSource.query(`DELETE FROM "user" WHERE id = $1`, [ana]);
    const [{ count }] = await dataSource.query(
      `SELECT count(*)::int AS count FROM gmail_connection WHERE "userId" = $1`,
      [ana],
    );
    expect(count).toBe(0);
  });

  // What breaks these: writing the whole connection for a rename or a reconnect,
  // or marking it revoked by id alone.
  it('keeps a reconnect and a rename that were each decided on the row before the other', async () => {
    const mine = connection(ana);
    await connections.insert(mine, GMAIL_ACCOUNTS_MAX);
    const load = async () => (await connections.findOwnById(scopeOf(ana), mine.id)).unwrap();
    const grant = {
      googleSubject: 'sub-1',
      accountEmail: 'ana@gmail.test',
      refreshTokenSealed: Buffer.from('sealed again'),
      scopes: ['https://www.googleapis.com/auth/gmail.modify'],
    };
    const [renamed, reconnected] = [await load(), await load()];

    reconnected.reconnect(grant, new Date());
    await connections.saveGrant(reconnected);
    renamed.rename('Work', new Date());
    await connections.saveLabel(renamed);
    expect(await load()).toMatchObject({
      label: 'Work',
      refreshTokenSealed: grant.refreshTokenSealed,
    });

    // The other order: the reconnect read the row before the rename.
    const stale = await load();
    const again = await load();
    again.rename('Home', new Date());
    await connections.saveLabel(again);
    stale.reconnect(
      { ...grant, refreshTokenSealed: Buffer.from('sealed a third time') },
      new Date(),
    );
    await connections.saveGrant(stale);
    expect((await load()).label).toBe('Home');

    // A call that Google refused on the grant before that one.
    await connections.markRevoked(again);
    expect((await load()).status).toBe('active');
    await connections.markRevoked(stale);
    expect((await load()).status).toBe('revoked');
  });

  const PLAN = (connectionId: string): MailPlan => ({
    kind: 'new',
    connectionId,
    accountEmail: 'ana@gmail.test',
    from: { email: 'ana@gmail.test', name: null },
    to: ['bo@client.test'],
    cc: [],
    bcc: [],
    recipientsFromMail: false,
    subject: 'Invoice 42',
    body: 'Paid',
    signature: true,
    original: null,
    threadId: null,
    attachments: [],
    draftId: null,
    draftMessageId: null,
  });

  const claimOf = (connectionId: string, approvalId = randomUUID()) =>
    MailSendEntity.claim({
      organizationId,
      userId: ana,
      connectionId,
      botId: null,
      approvalId,
      kind: 'new',
      accountEmail: 'ana@gmail.test',
      recipients: ['bo@client.test'],
      subject: 'Invoice 42',
    });

  it('claims a send once per approval, with one winner when two claims race', async () => {
    const account = connection(ana);
    await connections.insert(account, GMAIL_ACCOUNTS_MAX);
    const approvalId = randomUUID();

    const raced = await Promise.all([
      sends.claim(claimOf(account.id, approvalId)),
      sends.claim(claimOf(account.id, approvalId)),
    ]);

    expect(raced.filter(Boolean)).toHaveLength(1);
    const stored = (await sends.findByApproval(approvalId)).unwrap();
    expect(stored.status).toBe('sending');
  });

  /** What the day's cap counts for an account: a claim at a cap of 0 is refused with the count and writes nothing. */
  const sentInWindow = async (connectionId: string, since: Date): Promise<number | null> => {
    const refused = await sends.claimUnderCap(claimOf(connectionId), since, 0);
    return refused.outcome === 'over_cap' ? refused.sentInWindow : null;
  };

  it('counts what went and what is going in the day, not what failed, and keeps the record when the account goes', async () => {
    const account = connection(ana);
    await connections.insert(account, GMAIL_ACCOUNTS_MAX);
    const [sent, failed, going] = [claimOf(account.id), claimOf(account.id), claimOf(account.id)];
    for (const send of [sent, failed, going]) await sends.claim(send);
    sent.sent('g1', 't1', new Date());
    failed.failed(new Date());
    await sends.saveOutcome(sent);
    await sends.saveOutcome(failed);

    await expect(
      sentInWindow(account.id, systemClock.now().subtract(Duration.minutes(1)).toDate()),
    ).resolves.toBe(2);
    await expect(
      sentInWindow(account.id, systemClock.now().add(Duration.minutes(1)).toDate()),
    ).resolves.toBe(0);

    await dataSource.query(`DELETE FROM gmail_connection WHERE id = $1`, [account.id]);
    const own = await sends.findRecentOwn(scopeOf(ana), 10);
    expect(own).toHaveLength(3);
    expect(own.find((send) => send.id === sent.id)).toMatchObject({
      connectionId: null,
      status: 'sent',
      gmailMessageId: 'g1',
    });
    await expect(sends.findRecentOwn(scopeOf(ben, true), 10)).resolves.toEqual([]);
  });

  // What breaks this: writing the claim's `connectionId` back, which the foreign
  // key refuses once the account is gone, so mail that went out stayed `sending`.
  it('records a send whose account was removed while Gmail was sending it, once', async () => {
    const account = connection(ana);
    await connections.insert(account, GMAIL_ACCOUNTS_MAX);
    const send = claimOf(account.id);
    await sends.claim(send);
    await connections.delete(account);

    send.sent('g9', 't9', new Date());
    await sends.saveOutcome(send);
    send.failed(new Date());
    await sends.saveOutcome(send);

    const [stored] = await sends.findRecentOwn(scopeOf(ana), 1);
    expect(stored).toMatchObject({ connectionId: null, status: 'sent', gmailMessageId: 'g9' });
  });

  it('finds a due send, lets one of a claim and a cancel win, and keeps the plan only while it waits', async () => {
    const account = connection(ana);
    await connections.insert(account, GMAIL_ACCOUNTS_MAX);
    const due = MailSendEntity.schedule(
      {
        organizationId,
        userId: ana,
        connectionId: account.id,
        botId: null,
        approvalId: randomUUID(),
        kind: 'new',
        accountEmail: 'ana@gmail.test',
        recipients: ['bo@client.test'],
        subject: 'Invoice 42',
      },
      PLAN(account.id),
      systemClock.now().subtract(Duration.minutes(1)).toDate(),
    );
    await sends.claim(due);

    const found = (await sends.findDue(new Date(), 10)).filter((send) => send.id === due.id);
    expect(found).toHaveLength(1);
    expect(found[0].plan).toMatchObject({ subject: 'Invoice 42' });
    expect((await sends.findScheduledOwn(scopeOf(ana), 10)).items).toHaveLength(1);

    const day = systemClock.now().subtract(Duration.days(1)).toDate();
    const [claimed, cancelled] = await Promise.all([
      sends.claimDueUnderCap(due, day, 50).then((claim) => claim.outcome === 'claimed'),
      sends.cancelOwn(scopeOf(ana), due.id),
    ]);
    expect([claimed, cancelled].filter(Boolean)).toHaveLength(1);
    expect((await sends.findScheduledOwn(scopeOf(ana), 10)).items).toEqual([]);
    await expect(sends.cancelOwn(scopeOf(ben), due.id)).resolves.toBe(false);
  });

  // What breaks this: the list read as one capped page (the soonest 100, and
  // nothing later reachable), a cursor that went through a `Date` and so
  // re-reads or skips sends in the same millisecond, or a tie on the time
  // broken by anything but the id, so a send is read twice or never.
  it('walks the caller’s waiting sends past one page, soonest first, each once', async () => {
    const account = connection(ana);
    await connections.insert(account, GMAIL_ACCOUNTS_MAX);
    const schedule = async (userId: UserId, at: string, cancel = false) => {
      const send = MailSendEntity.schedule(
        {
          organizationId,
          userId,
          connectionId: account.id,
          botId: null,
          approvalId: randomUUID(),
          kind: 'new',
          accountEmail: 'ana@gmail.test',
          recipients: ['bo@client.test'],
          subject: at,
        },
        PLAN(account.id),
        systemClock.now().add(Duration.minutes(1)).toDate(),
      );
      await sends.claim(send);
      // Microseconds, which no `Date` carries, set by hand.
      await dataSource.query(`UPDATE mail_send SET "scheduledFor" = $2 WHERE id = $1`, [
        send.id,
        at,
      ]);
      if (cancel) await sends.cancelOwn(scopeOf(userId), send.id);
      return send.id;
    };
    const later = await schedule(ana, '2027-01-03 08:00:00+00');
    const tied = [
      await schedule(ana, '2027-01-01 10:00:00+00'),
      await schedule(ana, '2027-01-01 10:00:00+00'),
    ].sort();
    const second = await schedule(ana, '2027-01-01 09:00:00.0002+00');
    const first = await schedule(ana, '2027-01-01 09:00:00.0001+00');
    const next = await schedule(ana, '2027-01-02 08:00:00+00');
    const soonest = await schedule(ana, '2027-01-01 08:00:00+00');
    await schedule(ben, '2027-01-01 07:00:00+00');
    await schedule(ana, '2027-01-01 07:30:00+00', true);

    const walked: string[] = [];
    const pages: number[] = [];
    let after: Awaited<ReturnType<typeof sends.findScheduledOwn>>['next'] = null;
    do {
      const page = await sends.findScheduledOwn(scopeOf(ana), 2, after ?? undefined);
      walked.push(...page.items.map((send) => send.id));
      pages.push(page.items.length);
      after = page.next;
    } while (after && pages.length < 10);

    expect(walked).toEqual([soonest, first, second, ...tied, next, later]);
    expect(pages).toEqual([2, 2, 2, 1]);
  });

  it('refuses a scheduled row without its time or its plan', async () => {
    await expect(
      dataSource.query(
        `INSERT INTO mail_send ("organizationId", "userId", "approvalId", kind, "accountEmail", subject, status)
         VALUES ($1, $2, $3, 'new', 'ana@gmail.test', 'x', 'scheduled')`,
        [organizationId, ana, randomUUID()],
      ),
    ).rejects.toThrow(/CHK_mail_send_scheduled/);
  });

  it('lets only one of two sends approved at once take the last place under the day’s cap', async () => {
    const account = connection(ana);
    await connections.insert(account, GMAIL_ACCOUNTS_MAX);
    const since = systemClock.now().subtract(Duration.days(1)).toDate();
    for (let i = 0; i < 2; i += 1) await sends.claim(claimOf(account.id));

    const racers = [claimOf(account.id), claimOf(account.id)];
    const raced = await Promise.all(racers.map((send) => sends.claimUnderCap(send, since, 3)));

    expect(raced.map((claim) => claim.outcome).sort()).toEqual(['claimed', 'over_cap']);
    await expect(sentInWindow(account.id, since)).resolves.toBe(3);
  });

  it('lets only one of a send approved now and a scheduled one falling due take the last place', async () => {
    const account = connection(ana);
    await connections.insert(account, GMAIL_ACCOUNTS_MAX);
    const since = systemClock.now().subtract(Duration.days(1)).toDate();
    for (let i = 0; i < 2; i += 1) await sends.claim(claimOf(account.id));
    const due = MailSendEntity.schedule(
      {
        organizationId,
        userId: ana,
        connectionId: account.id,
        botId: null,
        approvalId: randomUUID(),
        kind: 'new',
        accountEmail: 'ana@gmail.test',
        recipients: ['bo@client.test'],
        subject: 'Invoice 43',
      },
      PLAN(account.id),
      systemClock.now().subtract(Duration.minutes(1)).toDate(),
    );
    await sends.claim(due);

    const raced = await Promise.all([
      sends.claimUnderCap(claimOf(account.id), since, 3),
      sends.claimDueUnderCap(due, since, 3),
    ]);

    expect(raced.map((claim) => claim.outcome).sort()).toEqual(['claimed', 'over_cap']);
    await expect(sentInWindow(account.id, since)).resolves.toBe(3);
    // A due send past the cap is failed by its claim, so no tick tries it again.
    await expect(sends.findDue(new Date(), 50)).resolves.not.toContainEqual(
      expect.objectContaining({ id: due.id }),
    );
  });

  // What breaks it: the message of a mail nobody confirmed kept for good, or that mail
  // left out of the day, so an account goes past its limit.
  it('drops the message of a due send Gmail never confirmed, and still counts it in the day', async () => {
    const account = connection(ana);
    await connections.insert(account, GMAIL_ACCOUNTS_MAX);
    const since = systemClock.now().subtract(Duration.days(1)).toDate();
    const { approvalId, ...claim } = claimOf(account.id).getProps();
    const due = MailSendEntity.schedule(
      { ...claim, approvalId },
      PLAN(account.id),
      systemClock.now().subtract(Duration.minutes(1)).toDate(),
    );
    await sends.claim(due);
    await sends.claimDueUnderCap(due, since, 50);
    const claimed = (await sends.findByApproval(approvalId)).unwrap();
    expect(claimed).toMatchObject({ status: 'sending', plan: { subject: 'Invoice 42' } });

    // The send the job holds, read before the claim, as it saves it.
    due.unconfirmed(new Date());
    await sends.saveOutcome(due);

    const stored = (await sends.findByApproval(approvalId)).unwrap();
    expect(stored).toMatchObject({ status: 'sending', plan: null });
    await expect(sentInWindow(account.id, since)).resolves.toBe(1);
  });

  // What breaks it: counting the day of an account that is gone, which Postgres refuses
  // (an empty text is no uuid), so this send stays first in the queue and no other goes.
  it('claims a due send whose account was disconnected while it waited', async () => {
    const account = connection(ana);
    await connections.insert(account, GMAIL_ACCOUNTS_MAX);
    const { approvalId, ...claim } = claimOf(account.id).getProps();
    await sends.claim(
      MailSendEntity.schedule(
        { ...claim, approvalId },
        PLAN(account.id),
        systemClock.now().subtract(Duration.minutes(1)).toDate(),
      ),
    );
    await connections.delete(account);
    const due = (await sends.findByApproval(approvalId)).unwrap();
    expect(due).toMatchObject({ status: 'scheduled', connectionId: null });

    const since = systemClock.now().subtract(Duration.days(1)).toDate();
    await expect(sends.claimDueUnderCap(due, since, 50)).resolves.toEqual({ outcome: 'claimed' });

    due.failed(new Date());
    await sends.saveOutcome(due);
    const stored = (await sends.findByApproval(approvalId)).unwrap();
    expect(stored).toMatchObject({ status: 'failed', plan: null });
  });
});
