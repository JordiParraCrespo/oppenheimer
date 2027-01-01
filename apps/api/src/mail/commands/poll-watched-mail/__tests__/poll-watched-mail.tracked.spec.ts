import { AppError, Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { externalEventDefinition } from '@oppenheimer/shared/automations';
import { testId } from '../../../../__tests__/ids.spec-support';
import { commandBusFake } from '../../../../__tests__/nest-fakes.spec-support';
import type { AutomationTriggerProps } from '../../../../automations/domain/automation.types';
import { triggerTakesEvent } from '../../../../automations/domain/triggers/trigger-address.policy';
import { triggerFromInput } from '../../../../automations/domain/triggers/trigger-config.policy';
import { watchedSubjectsFake } from '../../../../inbound-events/__tests__/inbound-events-ports.spec-support';
import type { ReceiveInboundDeliveryCommand } from '../../../../inbound-events/commands/receive-inbound-delivery/receive-inbound-delivery.command';
import type { ExternalEvent } from '../../../../inbound-events/domain/external-event.types';
import type { WatchedSubject } from '../../../../inbound-events/domain/watched-subject.types';
import {
  gmailConnectionRepositoryFake,
  gmailProviderFake,
  mailWatchStateRepositoryFake,
  tokenSealerFake,
} from '../../../__tests__/mail-ports.spec-support';
import { GmailCallResolver } from '../../../application/gmail-call.resolver';
import { MailTrackResolver } from '../../../application/mail-track.resolver';
import { MailWatchResolver } from '../../../application/mail-watch.resolver';
import type { GmailConnectionRepositoryPort } from '../../../database/gmail-connection.repository.port';
import { GmailConnectionEntity } from '../../../domain/gmail-connection.entity';
import { MailErrors } from '../../../domain/mail.errors';
import type { MailWatchState } from '../../../domain/mail-track.types';
import { GmailEventSource } from '../../../infrastructure/gmail-event-source.adapter';
import {
  GmailGrantRevokedError,
  type GmailMessageSummary,
  type GmailProviderPort,
} from '../../../infrastructure/gmail-provider.port';
import { PollWatchedMailCommand } from '../poll-watched-mail.command';
import { PollWatchedMailCommandHandler } from '../poll-watched-mail.command-handler';

/**
 * Tracked mail watches, against a synthetic mailbox: a shipment
 * already waiting is found on the first watch, a change missed while the
 * watch was paused is told once when it is back, a reminder repeating a
 * state is quiet, two shipments of one order stay two, and every catch-up
 * is one wake, never one per old mail. A plain new-mail watch still starts
 * from now, the two kinds never wake each other, and a revoked account is
 * not read. The poll, the Gmail call, the hub's dedupe and the trigger match
 * are the real code; only Gmail and the rows are doubles. What breaks this:
 * a catch-up replaying old mail as new mail, a ledger keyed by order or
 * thread, a reminder waking the routine, a missed change told twice, or a
 * catch-up that searches past its window.
 */

const STARTED = Time.fromDate(new Date('2026-11-20T12:00:00Z'));
const clock = new FakeClock(STARTED);
/** Further back than any mail here, for a search that names no window. */
const DAYS_OF_ALL_MAIL = 3650;
const ago = (age: Duration) => clock.now().subtract(age).toDate();

type Mail = GmailMessageSummary & { history: number; inbox: boolean };

/** A Gmail mailbox: mail arrives with a history id; old history can be lost. */
class SyntheticMailbox {
  mail: Mail[] = [];
  history = 100;
  keptFrom = 0;
  searches: string[] = [];
  /** Each search page's size: the gateway reads a page's envelopes all at once. */
  pages: number[] = [];
  revoked = false;

  arrive(
    id: string,
    subject: string,
    at: Date = ago(Duration.milliseconds(0)),
    from = 'Parcels <track@carrier.test>',
  ) {
    this.history += 1;
    this.mail.push({
      id,
      threadId: `thread-${subject.match(/Order (\d+)/)?.[1] ?? id}`,
      from,
      to: 'ana@gmail.test',
      cc: '',
      subject,
      date: at,
      snippet: '',
      labelIds: ['INBOX'],
      attachments: [],
      history: this.history,
      inbox: true,
    });
  }

  /** Only what `from:`, `in:inbox` and `newer_than:` in a query say; enough for these cases. */
  private matches(query: string, mail: Mail): boolean {
    const from = query.match(/from:(\S+?)\)?(\s|$)/)?.[1];
    const days = Number(query.match(/newer_than:(\d+)d/)?.[1] ?? DAYS_OF_ALL_MAIL);
    return (
      (!from || mail.from.includes(from)) &&
      (!query.includes('in:inbox') || mail.inbox) &&
      (mail.date ?? new Date(0)) >= ago(Duration.days(days))
    );
  }

  /** A catch-up search that fails, as Gmail's quota refusing it does. */
  searchFails: Error | null = null;

  private guard() {
    if (this.revoked) throw new GmailGrantRevokedError('invalid_grant');
  }

  provider(): Partial<GmailProviderPort> {
    return {
      isConfigured: () => true,
      currentHistoryId: async () => {
        this.guard();
        return String(this.history);
      },
      newMessages: async (_grant, start, max) => {
        this.guard();
        if (Number(start) < this.keptFrom) return null;
        const arrived = this.mail.filter((mail) => mail.history > Number(start)).slice(0, max);
        return {
          messageIds: arrived.map((mail) => mail.id),
          inboxIds: arrived.filter((mail) => mail.inbox).map((mail) => mail.id),
          historyId: String(arrived.at(-1)?.history ?? this.history),
        };
      },
      matchingIds: async (_grant, query, among) =>
        this.mail
          .filter((mail) => among.includes(mail.id) && this.matches(query, mail))
          .map((m) => m.id),
      readSummaries: async (_grant, ids) => this.mail.filter((mail) => ids.includes(mail.id)),
      search: async (_grant, request) => {
        this.guard();
        if (this.searchFails) throw this.searchFails;
        this.searches.push(request.query);
        this.pages.push(request.maxResults);
        const found = this.mail
          .filter((mail) => this.matches(request.query, mail))
          .sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0));
        const from = Number(request.pageToken ?? 0);
        const page = found.slice(from, from + request.maxResults);
        const next = from + page.length;
        return {
          messages: page,
          nextPageToken: next < found.length ? String(next) : null,
          resultSizeEstimate: found.length,
        };
      },
    };
  }
}

/** The ledger rows, written only at the version read, as the repository does. */
class LedgerRows {
  rows = new Map<string, MailWatchState>();
  /** Another poll moves the row between this poll's read and its write, once. */
  overtakeNext = false;
  async findMany(ids: readonly string[]) {
    return [...this.rows.values()].filter((row) => ids.includes(row.triggerId));
  }
  async write(state: MailWatchState) {
    if (this.overtakeNext) {
      this.overtakeNext = false;
      const row = this.rows.get(state.triggerId);
      if (row) this.rows.set(state.triggerId, { ...row, version: row.version + 1 });
    }
    const stored = this.rows.get(state.triggerId);
    if ((stored?.version ?? 0) !== state.version) return false;
    this.rows.set(state.triggerId, { ...state, version: state.version + 1 });
    return true;
  }
}

const SHIPMENTS = {
  keyAfter: 'shipment',
  states: ['delivered', 'out for delivery', 'shipped'],
  reconcileDays: 3,
};

function setup() {
  const mailbox = new SyntheticMailbox();
  const connection = GmailConnectionEntity.connect({
    organizationId: testId('org-1'),
    userId: testId('owner-1'),
    googleSubject: 'sub-1',
    accountEmail: 'ana@gmail.test',
    label: 'Personal',
    refreshTokenSealed: Buffer.from('sealed'),
    scopes: [],
    historyId: null,
  });
  let mark: string | null = null;
  const connections: Pick<
    GmailConnectionRepositoryPort,
    | 'findManyForSystem'
    | 'markHistory'
    | 'forgetHistoryExcept'
    | 'markRevoked'
    | 'recordWatchRead'
    | 'recordWatchFailure'
  > = {
    // The repository reads active connections only (`status = 'active'`).
    findManyForSystem: async (ids) =>
      ids.includes(connection.id) && connection.isActive
        ? [
            GmailConnectionEntity.create({
              id: connection.id,
              createdAt: connection.createdAt,
              updatedAt: connection.updatedAt,
              props: { ...connection.getProps(), historyId: mark },
            }),
          ]
        : [],
    markHistory: async (_connection, historyId) => {
      mark = historyId;
      return true;
    },
    forgetHistoryExcept: async (ids) => {
      if (!ids.includes(connection.id)) mark = null;
      return 0;
    },
    markRevoked: async () => connection.revoke(clock.now().toDate()),
    recordWatchRead: vi.fn(async () => undefined),
    recordWatchFailure: vi.fn(async () => undefined),
  };
  const sealer = tokenSealerFake({ isConfigured: () => true, open: () => 'refresh' });
  const gmail = new GmailCallResolver(
    gmailProviderFake(mailbox.provider()),
    sealer,
    gmailConnectionRepositoryFake(connections),
    clock,
  );

  const triggers: AutomationTriggerProps[] = [];
  const add = (query: string | null, track: typeof SHIPMENTS | null) => {
    const trigger = triggerFromInput(
      { source: 'gmail', event: 'mail_received', connectionId: connection.id, query, track },
      triggers.length,
    );
    triggers.push(trigger);
    return trigger.id;
  };
  const paused = new Set<string>();

  // The hub: a delivery id stored once, an event id stored once, then each trigger it fires.
  const deliveries = new Set<string>();
  const hubDown = { next: false };
  const events = new Set<string>();
  const wakes: { triggerId: string; event: ExternalEvent }[] = [];
  const source = new GmailEventSource();
  const hub = async (command: ReceiveInboundDeliveryCommand) => {
    if (hubDown.next) {
      hubDown.next = false;
      throw new Error('the database went away');
    }
    if (deliveries.has(command.deliveryId)) return 'duplicate';
    deliveries.add(command.deliveryId);
    const normalized = source.normalize({
      id: command.deliveryId,
      source: 'gmail',
      deliveryId: command.deliveryId,
      eventName: command.eventName,
      payload: command.payload,
      receivedAt: clock.now().toDate(),
    });
    const definition = externalEventDefinition('gmail', 'mail_received');
    for (const event of normalized) {
      if (events.has(event.externalId)) continue;
      events.add(event.externalId);
      for (const trigger of triggers) {
        if (paused.has(trigger.id) || !definition) continue;
        if (triggerTakesEvent(definition, trigger, event.attributes)) {
          wakes.push({ triggerId: trigger.id, event });
        }
      }
    }
    return 'stored';
  };

  const watched = (): WatchedSubject[] => {
    const live = triggers.filter(
      (trigger): trigger is Extract<AutomationTriggerProps, { source: 'gmail' }> =>
        trigger.source === 'gmail' && !paused.has(trigger.id),
    );
    if (live.length === 0) return [];
    const query = (trigger: (typeof live)[number]) =>
      trigger.config.filter.op === 'equals' ? trigger.config.filter.value : null;
    return [
      {
        organizationId: testId('org-1'),
        subjectRef: connection.id,
        filters: live.filter((t) => !t.config.track).map(query),
        tracked: live.flatMap((t) =>
          t.config.track ? [{ triggerId: t.id, query: query(t), track: t.config.track }] : [],
        ),
      },
    ];
  };
  const ledger = new LedgerRows();
  const states = mailWatchStateRepositoryFake({
    findMany: (ids) => ledger.findMany(ids),
    write: (state) => ledger.write(state),
  });
  const handler = new PollWatchedMailCommandHandler(
    watchedSubjectsFake({ findWatchedSubjects: async () => watched() }),
    commandBusFake(hub),
    new MailWatchResolver(gmail),
    new MailTrackResolver(gmail, commandBusFake(hub), states),
    gmailConnectionRepositoryFake(connections),
  );
  const poll = async (minutes = 1) => {
    const now = clock.advance(Duration.minutes(minutes)).toDate();
    const before = wakes.length;
    await handler.execute(new PollWatchedMailCommand({ now }));
    return wakes.slice(before);
  };
  return { mailbox, connection, connections, add, paused, poll, ledger, wakes, hubDown };
}

const told = (wake: { event: ExternalEvent } | undefined) => String(wake?.event.context.body);

describe('PollWatchedMailCommandHandler, tracked watches', () => {
  beforeEach(() => {
    clock.set(STARTED);
  });

  it('finds a shipment already waiting on the first watch, in one wake, and reads no further back than its window', async () => {
    const { mailbox, add, poll } = setup();
    mailbox.arrive('old', 'Your shipment Z9 shipped', ago(Duration.days(10)));
    mailbox.arrive('a1', 'Order 555: shipment A1 shipped', ago(Duration.days(1)));
    mailbox.arrive('b2', 'Order 556: shipment B2 is out for delivery', ago(Duration.hours(2)));
    const watch = add('from:carrier.test', SHIPMENTS);

    const [wake, ...more] = await poll();

    expect(more).toEqual([]);
    expect(wake.triggerId).toBe(watch);
    expect(wake.event.attributes).toMatchObject({ forTrigger: watch, catchUp: true });
    expect(told(wake)).toContain('A1: shipped');
    expect(told(wake)).toContain('B2: out for delivery');
    expect(told(wake)).not.toContain('Z9');
    expect(new Set(mailbox.searches)).toEqual(
      new Set(['(from:carrier.test) newer_than:3d -in:sent -in:drafts -in:chats']),
    );
    // Caught up: the next minute reads only what arrives, and nothing did.
    const searched = mailbox.searches.length;
    expect(await poll()).toEqual([]);
    expect(mailbox.searches).toHaveLength(searched);
  });

  // A page of fifty read every envelope at once, past what Gmail's call limiter
  // queues, so a busy inbox's catch-up failed every minute and never woke.
  it('catches up on a busy window a few mails at a time, and reads no more than fifty', async () => {
    const { mailbox, add, poll } = setup();
    for (let n = 0; n < 60; n += 1) {
      mailbox.arrive(`m${n}`, `Shipment S${n} shipped`, ago(Duration.minutes(60 - n)));
    }
    add('from:carrier.test', SHIPMENTS);

    const [wake, ...more] = await poll();
    expect(more).toEqual([]);
    expect(wake.event.context.changed).toBe(50);
    expect(Math.max(...mailbox.pages)).toBeLessThanOrEqual(8);
    expect(mailbox.pages.reduce((sum, size) => sum + size, 0)).toBe(50);
    // The newest fifty, twenty of them listed oldest first and the rest counted.
    expect(told(wake)).toMatch(/^S10: shipped/);
    expect(told(wake)).toContain('S29: shipped');
    expect(told(wake)).toMatch(/\n\+30$/);
    expect(told(wake)).not.toContain('S9: shipped');
  });

  it('tells a change missed while the watch was paused once when it is back, however the gap is read', async () => {
    const { mailbox, add, paused, poll } = setup();
    // Another routine keeps the account's mark moving through the pause.
    add(null, null);
    const watch = add('from:carrier.test', SHIPMENTS);
    mailbox.arrive('a1', 'Order 555: shipment A1 shipped', ago(Duration.days(1)));
    expect(told((await poll()).find((wake) => wake.triggerId === watch))).toContain('A1: shipped');

    paused.add(watch);
    mailbox.arrive('a1-done', 'Order 555: shipment A1 delivered');
    await poll();
    await poll();
    paused.delete(watch);

    const back = (await poll()).filter((wake) => wake.triggerId === watch);
    expect(back).toHaveLength(1);
    expect(told(back[0])).toContain('A1: delivered (was shipped)');
    const searched = mailbox.searches.length;
    expect(await poll()).toEqual([]);
    expect(mailbox.searches).toHaveLength(searched);
  });

  // The account's health: a tracked watch that cannot read its mail leaves the
  // account failing on its card, never "checked", though the mailbox's own read worked.
  it('records the account failing when a tracked watch cannot read its mail', async () => {
    const { mailbox, connection, connections, add, poll } = setup();
    add('from:carrier.test', SHIPMENTS);
    mailbox.searchFails = new AppError(MailErrors.GMAIL_RATE_LIMITED);

    await poll();
    expect(connections.recordWatchRead).toHaveBeenCalledWith(
      connection.id,
      clock.now().toDate(),
      false,
    );
    expect(connections.recordWatchFailure).toHaveBeenCalledWith(
      connection.id,
      clock.now().toDate(),
      'rate_limited',
    );
  });

  it('catches up once when Gmail no longer keeps the history it last read from', async () => {
    const { mailbox, add, poll } = setup();
    const watch = add('from:carrier.test', SHIPMENTS);
    mailbox.arrive('a1', 'Your shipment A1 shipped', ago(Duration.days(1)));
    await poll();
    mailbox.arrive('a1-out', 'Your shipment A1 is out for delivery');
    mailbox.keptFrom = mailbox.history + 1;

    const [wake, ...more] = await poll();
    expect(more).toEqual([]);
    expect(wake.triggerId).toBe(watch);
    expect(told(wake)).toContain('A1: out for delivery (was shipped)');
    expect(await poll()).toEqual([]);
  });

  it('stays quiet on a reminder that repeats a state already told, and on an older mail arriving late', async () => {
    const { mailbox, add, poll } = setup();
    add('from:carrier.test', SHIPMENTS);
    mailbox.arrive('a1', 'Shipment A1 is out for delivery', ago(Duration.hours(1)));
    expect(await poll()).toHaveLength(1);

    mailbox.arrive('a1-again', 'Reminder: shipment A1 is out for delivery');
    expect(await poll()).toEqual([]);
    mailbox.arrive('a1-late', 'Shipment A1 shipped', ago(Duration.hours(5)));
    expect(await poll()).toEqual([]);

    mailbox.arrive('a1-done', 'Shipment A1 delivered');
    const [wake] = await poll();
    expect(told(wake)).toContain('A1: delivered (was out for delivery)');
  });

  // Two polls that read one version and delivered before writing both woke
  // the routine, the loser with what had already stopped being true.
  it('lets a poll that lost the ledger to another tell nothing', async () => {
    const { mailbox, add, poll, ledger } = setup();
    add('from:carrier.test', SHIPMENTS);
    mailbox.arrive('a1', 'Shipment A1 shipped', ago(Duration.days(1)));
    expect(await poll()).toHaveLength(1);

    mailbox.arrive('a1-done', 'Shipment A1 delivered');
    ledger.overtakeNext = true;
    expect(await poll()).toEqual([]);
  });

  // Claimed and then not handed over (the hub failed, the process died) left
  // a change in the ledger that no poll would ever tell.
  it('hands over on the next poll a change it claimed and could not hand over, once', async () => {
    const { mailbox, add, poll, ledger } = setup();
    const watch = add('from:carrier.test', SHIPMENTS);
    mailbox.arrive('a1', 'Shipment A1 shipped', ago(Duration.days(1)));
    expect(await poll()).toHaveLength(1);

    mailbox.arrive('a1-done', 'Shipment A1 delivered');
    // The write that clears what it owed loses: still owed, handed over again, stored once.
    const write = ledger.write.bind(ledger);
    let calls = 0;
    ledger.write = async (state) => (++calls === 2 ? false : write(state));
    const wakes = [...(await poll()), ...(await poll()), ...(await poll())];
    expect(wakes.map((wake) => told(wake))).toEqual([
      expect.stringContaining('A1: delivered (was shipped)'),
    ]);
    expect(ledger.rows.get(watch)?.pending).toBeNull();
  });

  it('tells a change again on the next poll when handing it to the hub failed', async () => {
    const { mailbox, add, poll, hubDown } = setup();
    add('from:carrier.test', SHIPMENTS);
    mailbox.arrive('a1', 'Shipment A1 shipped', ago(Duration.days(1)));
    expect(await poll()).toHaveLength(1);

    mailbox.arrive('a1-done', 'Shipment A1 delivered');
    hubDown.next = true;
    expect(await poll()).toEqual([]);
    const [wake, ...more] = await poll();
    expect(more).toEqual([]);
    expect(told(wake)).toContain('A1: delivered (was shipped)');
    expect(await poll()).toEqual([]);
  });

  it('keeps two shipments of one order apart', async () => {
    const { mailbox, add, poll } = setup();
    add('from:carrier.test', SHIPMENTS);
    mailbox.arrive('a1', 'Order 555: shipment A1 shipped', ago(Duration.days(1)));
    mailbox.arrive('b2', 'Order 555: shipment B2 shipped', ago(Duration.days(1)));
    expect(told((await poll())[0])).toMatch(/A1: shipped[\s\S]*B2: shipped/);

    mailbox.arrive('b2-done', 'Order 555: shipment B2 delivered');
    const [wake, ...more] = await poll();
    expect(more).toEqual([]);
    expect(told(wake)).toContain('B2: delivered (was shipped)');
    expect(told(wake)).not.toContain('A1');
  });

  it('leaves a plain new-mail watch starting from now, and never wakes one kind for the other', async () => {
    const { mailbox, add, poll } = setup();
    mailbox.arrive('a1', 'Your shipment A1 shipped', ago(Duration.days(1)));
    const plain = add('from:carrier.test', null);
    const tracked = add('from:carrier.test', SHIPMENTS);

    const first = await poll();
    expect(first.map((wake) => wake.triggerId)).toEqual([tracked]);

    mailbox.arrive('a1-done', 'Your shipment A1 delivered');
    const next = await poll();
    expect(next.map((wake) => wake.triggerId).sort()).toEqual([plain, tracked].sort());
    const plainWake = next.find((wake) => wake.triggerId === plain);
    expect(plainWake?.event.externalId).toMatch(/:a1-done$/);

    mailbox.arrive('a1-again', 'Reminder: your shipment A1 delivered');
    expect((await poll()).map((wake) => wake.triggerId)).toEqual([plain]);
  });

  it('does not read an account whose grant was revoked, and writes it no ledger', async () => {
    const { mailbox, connection, add, poll, ledger } = setup();
    add('from:carrier.test', SHIPMENTS);
    mailbox.arrive('a1', 'Your shipment A1 shipped', ago(Duration.days(1)));
    mailbox.revoked = true;

    expect(await poll()).toEqual([]);
    expect(connection.isActive).toBe(false);
    expect(ledger.rows.size).toBe(0);

    const read = mailbox.searches.length;
    expect(await poll()).toEqual([]);
    expect(mailbox.searches).toHaveLength(read);
  });
});
