import { ConfigService } from '@nestjs/config';
import { Duration, Time } from '@oppenheimer/backend-core';
import { testId } from '../../../../__tests__/ids.spec-support';
import { commandBusFake } from '../../../../__tests__/nest-fakes.spec-support';
import { watchedSubjectsFake } from '../../../../inbound-events/__tests__/inbound-events-ports.spec-support';
import type { ReceiveInboundDeliveryCommand } from '../../../../inbound-events/commands/receive-inbound-delivery/receive-inbound-delivery.command';
import type { WatchedSubject } from '../../../../inbound-events/domain/watched-subject.types';
import { gmailCallResolverFake } from '../../../__tests__/mail-collaborators.spec-support';
import { gmailConnectionRepositoryFake } from '../../../__tests__/mail-ports.spec-support';
import { MailTrackResolver } from '../../../application/mail-track.resolver';
import { MailWatchResolver } from '../../../application/mail-watch.resolver';
import type { GmailConnectionRepositoryPort } from '../../../database/gmail-connection.repository.port';
import type { MailWatchStateRepositoryPort } from '../../../database/mail-watch-state.repository.port';
import { GmailConnectionEntity } from '../../../domain/gmail-connection.entity';
import type { MailWatchState } from '../../../domain/mail-track.types';
import { GmailGateway } from '../../../infrastructure/gmail.gateway';
import { GmailProviderError } from '../../../infrastructure/gmail-provider.port';
import { PollWatchedMailCommand } from '../poll-watched-mail.command';
import { PollWatchedMailCommandHandler } from '../poll-watched-mail.command-handler';

/**
 * A watched query's answer read past its page budget, end to end: the poll,
 * both resolvers and the real Gmail gateway, over a double of Gmail's HTTP.
 * The one message that arrived is the 5,001st newest a busy query matches, so
 * it sits on page 11 of a walk that reads ten. What breaks this: a walk that
 * stops at its budget and answers "no match", so the message wakes nothing
 * and the mark (account and tracked) moves past it for good; or a walk with
 * no bound at all. A read that cannot settle a message holds the mark and
 * says the account is failing; the next poll reads from the same mark and
 * hands each message over once.
 */

const CONFIG: Record<string, string> = {
  'mail.googleAuthUrl': 'https://accounts.example.test/o/oauth2/v2/auth',
  'mail.googleOauthBaseUrl': 'https://oauth2.example.test',
  'mail.gmailApiBaseUrl': 'https://gmail.example.test',
  'oauth.google.clientId': 'client',
  'oauth.google.clientSecret': 'secret',
  'app.frontendUrl': 'https://console.example.test',
};
const config = new ConfigService(CONFIG);

const NOW = new Date('2026-12-21T12:00:00Z');
const LATE = 'late';
const LATE_SENT = Time.fromDate(NOW).subtract(Duration.hours(1));
const LATE_AT = LATE_SENT.toEpochMilliseconds();
/** Gmail's epoch milliseconds for a mail sent this long after `late`. */
const afterLate = (wait: Duration) => LATE_SENT.add(wait).toEpochMilliseconds();
const QUERY = 'from:alerts@busy.test';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

/**
 * Gmail as the gateway reads it: the history since 100 holds one arrival,
 * `late`; a search answers its matches newest first, 500 a page, and keeps
 * only what `after:`/`before:` (epoch seconds) let through.
 */
class GmailDouble {
  /** Newer than `late`, all matching the watched query: 5,000 of them, ten full pages. */
  busy = Array.from({ length: 5_000 }, (_, i) => ({
    id: `busy-${i}`,
    at: afterLate(Duration.milliseconds(1_000 + i)),
  }));
  /** Whether `late` matches the watched query at all. */
  lateMatches = true;
  /** How many share `late`'s second, so a narrowed search fills a page too. */
  sameSecond = 0;
  searches: { q: string; pageToken: string | null }[] = [];

  fetch = vi.fn(async (input: string | URL) => {
    const url = new URL(String(input));
    if (url.hostname === 'oauth2.example.test') return json(200, { access_token: 'ya29' });
    const path = url.pathname.replace('/gmail/v1/users/me/', '');
    if (path === 'history') {
      return json(200, {
        history: [{ id: '101', messagesAdded: [{ message: { id: LATE, labelIds: ['INBOX'] } }] }],
        historyId: '200',
      });
    }
    if (path === 'messages') return json(200, this.search(url.searchParams));
    if (path === `messages/${LATE}`) {
      return json(200, {
        id: LATE,
        threadId: 't-late',
        labelIds: ['INBOX'],
        snippet: '',
        internalDate: String(LATE_AT),
        payload: { headers: [{ name: 'Subject', value: 'Shipment 42Z shipped' }] },
      });
    }
    return json(404, { error: { code: 404 } });
  });

  private search(params: URLSearchParams) {
    const q = params.get('q') ?? '';
    const pageToken = params.get('pageToken');
    this.searches.push({ q, pageToken });
    const after = Number(q.match(/after:(\d+)/)?.[1] ?? 0) * 1000;
    const before = Number(q.match(/before:(\d+)/)?.[1] ?? Number.POSITIVE_INFINITY) * 1000;
    const crowd = Array.from({ length: this.sameSecond }, (_, i) => ({
      id: `crowd-${i}`,
      at: afterLate(Duration.milliseconds(1)),
    }));
    const all = [...this.busy, ...crowd, ...(this.lateMatches ? [{ id: LATE, at: LATE_AT }] : [])]
      .filter((each) => each.at > after && each.at < before)
      .sort((a, b) => b.at - a.at);
    const from = Number(pageToken ?? 0);
    const size = Number(params.get('maxResults'));
    const page = all.slice(from, from + size);
    const next = from + page.length;
    return {
      messages: page.map(({ id }) => ({ id, threadId: `t-${id}` })),
      ...(next < all.length ? { nextPageToken: String(next) } : {}),
    };
  }
}

function setup(subject: Omit<WatchedSubject, 'organizationId' | 'subjectRef'>) {
  const gmail = new GmailDouble();
  vi.stubGlobal('fetch', gmail.fetch);
  const connection = GmailConnectionEntity.connect({
    organizationId: testId('org-1'),
    userId: testId('owner-1'),
    googleSubject: 'sub-1',
    accountEmail: 'ana@gmail.test',
    label: 'Personal',
    refreshTokenSealed: Buffer.from('sealed'),
    scopes: [],
    historyId: '100',
  });
  const gateway = new GmailGateway(config);
  const call = gmailCallResolverFake({
    call: async (_connection, run) => {
      try {
        return await run(gateway, { connectionId: connection.id, refreshToken: '1//ana' });
      } catch (error) {
        // What GmailCallResolver makes of a provider failure: the account is unavailable.
        if (error instanceof GmailProviderError) throw Object.assign(error, { code: 'MAIL_005' });
        throw error;
      }
    },
  });
  const marks: string[] = [];
  const failures: string[] = [];
  const connections: Pick<
    GmailConnectionRepositoryPort,
    | 'findManyForSystem'
    | 'markHistory'
    | 'forgetHistoryExcept'
    | 'recordWatchRead'
    | 'recordWatchFailure'
  > = {
    findManyForSystem: async () => [
      GmailConnectionEntity.create({
        id: connection.id,
        createdAt: connection.createdAt,
        updatedAt: connection.updatedAt,
        props: { ...connection.getProps(), historyId: marks.at(-1) ?? '100' },
      }),
    ],
    markHistory: async (_c, historyId) => {
      marks.push(historyId);
      return true;
    },
    forgetHistoryExcept: async () => 0,
    recordWatchRead: async () => undefined,
    recordWatchFailure: async (_id, _at, failure) => {
      failures.push(failure);
    },
  };
  const ledger = new Map<string, MailWatchState>();
  const states: MailWatchStateRepositoryPort = {
    findMany: async (ids) => [...ledger.values()].filter((row) => ids.includes(row.triggerId)),
    write: async (state) => {
      if ((ledger.get(state.triggerId)?.version ?? 0) !== state.version) return false;
      ledger.set(state.triggerId, { ...state, version: state.version + 1 });
      return true;
    },
  };
  const delivered: ReceiveInboundDeliveryCommand[] = [];
  const bus = commandBusFake(async (command: ReceiveInboundDeliveryCommand) => {
    delivered.push(command);
  });
  const subjects = watchedSubjectsFake({
    findWatchedSubjects: async () => [
      { organizationId: testId('org-1'), subjectRef: connection.id, ...subject },
    ],
  });
  const handler = new PollWatchedMailCommandHandler(
    subjects,
    bus,
    new MailWatchResolver(call),
    new MailTrackResolver(call, bus, states),
    gmailConnectionRepositoryFake(connections),
  );
  const poll = () => handler.execute(new PollWatchedMailCommand({ now: NOW }));
  return { poll, gmail, marks, failures, delivered, ledger };
}

const delivers = (command: ReceiveInboundDeliveryCommand) =>
  (command.payload as { messages?: { id: string }[] }).messages?.map(({ id }) => id) ?? [];

afterEach(() => vi.unstubAllGlobals());

describe('a watched query whose match is past the page budget', () => {
  it('wakes on the message on page 11 and moves the mark past it', async () => {
    const { poll, gmail, marks, delivered, failures } = setup({ filters: [QUERY], tracked: [] });

    expect(await poll()).toBe(1);
    expect(delivered.flatMap(delivers)).toEqual([LATE]);
    expect(marks).toEqual(['200']);
    expect(failures).toEqual([]);
    // The bound holds: ten pages of the query, then one narrow search, never page 11.
    const watched = gmail.searches.filter(({ q }) => !q.includes('after:'));
    expect(watched).toHaveLength(10);
    expect(gmail.searches.filter(({ q }) => q.includes('after:'))).toHaveLength(1);
  });

  it('answers no match only where Gmail’s results ended without the message', async () => {
    const { poll, gmail, marks, delivered, failures } = setup({ filters: [QUERY], tracked: [] });
    gmail.lateMatches = false;

    expect(await poll()).toBe(0);
    expect(delivered).toEqual([]);
    expect(marks).toEqual(['200']);
    expect(failures).toEqual([]);
  });

  it('holds the mark and says the account is failing when the message cannot be settled, then resumes from it once', async () => {
    const { poll, gmail, marks, delivered, failures } = setup({ filters: [QUERY], tracked: [] });
    gmail.sameSecond = 600;

    expect(await poll()).toBe(0);
    expect(delivered).toEqual([]);
    expect(marks).toEqual([]);
    expect(failures).toEqual(['unavailable']);

    gmail.sameSecond = 0;
    expect(await poll()).toBe(1);
    expect(delivered.flatMap(delivers)).toEqual([LATE]);
    expect(delivered[0].deliveryId).toMatch(/:100:200$/);
    expect(marks).toEqual(['200']);
  });

  const TRACKED = {
    triggerId: 'trigger-track',
    query: QUERY,
    track: { keyAfter: 'shipment', states: ['delivered', 'shipped'], reconcileDays: 3 },
  };

  it('tells a tracked watch of the change on page 11, and its ledger moves to the account’s mark', async () => {
    const { poll, gmail, delivered, ledger, failures } = setup({ filters: [], tracked: [TRACKED] });
    // The watch read once already at 100, so this poll reads what arrived, not a catch-up.
    ledger.set(TRACKED.triggerId, {
      triggerId: TRACKED.triggerId,
      organizationId: testId('org-1'),
      historyId: '100',
      items: [],
      pending: null,
      version: 1,
    });

    expect(await poll()).toBe(1);
    expect(delivered).toHaveLength(1);
    expect(JSON.stringify(delivered[0].payload)).toContain('42Z');
    expect(ledger.get(TRACKED.triggerId)).toMatchObject({ historyId: '200', pending: null });
    expect(failures).toEqual([]);
    expect(gmail.searches.filter(({ q }) => !q.includes('after:'))).toHaveLength(10);
  });

  it('leaves a tracked watch’s ledger where it was when its match cannot be settled', async () => {
    const { poll, gmail, delivered, ledger, failures, marks } = setup({
      filters: [],
      tracked: [TRACKED],
    });
    gmail.sameSecond = 600;
    const before: MailWatchState = {
      triggerId: TRACKED.triggerId,
      organizationId: testId('org-1'),
      historyId: '100',
      items: [],
      pending: null,
      version: 1,
    };
    ledger.set(TRACKED.triggerId, before);

    expect(await poll()).toBe(0);
    expect(delivered).toEqual([]);
    expect(ledger.get(TRACKED.triggerId)).toEqual(before);
    expect(failures).toEqual(['unavailable']);
    // The account's mark moves on regardless: the watch's next read is a catch-up over its window.
    expect(marks).toEqual(['200']);
  });
});
