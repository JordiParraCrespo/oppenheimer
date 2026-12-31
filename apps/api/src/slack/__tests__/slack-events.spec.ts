import type { BotId, OrganizationId, UserId } from '@oppenheimer/shared';
import { testId } from '../../__tests__/ids.spec-support';
import { commandBusFake, queryBusFake } from '../../__tests__/nest-fakes.spec-support';
import { NotifySlackOwnerCommand } from '../commands/notify-slack-owner/notify-slack-owner.command';
import { NotifySlackOwnerCommandHandler } from '../commands/notify-slack-owner/notify-slack-owner.command-handler';
import { SLACK_LATE_LINE } from '../domain/slack-inbound.policy';
import 'reflect-metadata';
import { createHmac } from 'node:crypto';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { AppError, Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import type { DomainEvent } from '@oppenheimer/backend-ddd';
import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { watchedSubjectsFake } from '../../inbound-events/__tests__/inbound-events-ports.spec-support';
import type { ReceiveInboundDeliveryCommand } from '../../inbound-events/commands/receive-inbound-delivery/receive-inbound-delivery.command';
import { SlackBotAppResolver } from '../application/slack-bot-app.resolver';
import { SlackChannelWatchResolver } from '../application/slack-channel-watch.resolver';
import { SLACK_NAMES_DEADLINE_MS, SlackLineResolver } from '../application/slack-line.resolver';
import { ConnectSlackCommand } from '../commands/connect-slack/connect-slack.command';
import { ConnectSlackCommandHandler } from '../commands/connect-slack/connect-slack.command-handler';
import { MarkSlackWorkingCommand } from '../commands/mark-slack-working/mark-slack-working.command';
import { MarkSlackWorkingCommandHandler } from '../commands/mark-slack-working/mark-slack-working.command-handler';
import { ReactOnSlackCommand } from '../commands/react-on-slack/react-on-slack.command';
import { ReactOnSlackCommandHandler } from '../commands/react-on-slack/react-on-slack.command-handler';
import { ReceiveSlackEventCommand } from '../commands/receive-slack-event/receive-slack-event.command';
import { ReceiveSlackEventCommandHandler } from '../commands/receive-slack-event/receive-slack-event.command-handler';
import { ReplyOnSlackCommand } from '../commands/reply-on-slack/reply-on-slack.command';
import { ReplyOnSlackCommandHandler } from '../commands/reply-on-slack/reply-on-slack.command-handler';
import type { SlackAccountRepositoryPort } from '../database/slack-account.repository.port';
import { SlackAccessLostDomainEvent } from '../domain/events/slack-access-lost.domain-event';
import { SlackOwnerWroteDomainEvent } from '../domain/events/slack-owner-wrote.domain-event';
import { SlackErrors } from '../domain/slack.errors';
import { SlackAccountEntity } from '../domain/slack-account.entity';
import { slackReactionName } from '../domain/slack-reaction.policy';
import type { SlackSealerPort } from '../infrastructure/slack-sealer.port';
import type { SlackWebApiPort } from '../infrastructure/slack-web-api.port';
import { FindSlackImagesQuery } from '../queries/find-slack-images/find-slack-images.query';
import { FindSlackImagesQueryHandler } from '../queries/find-slack-images/find-slack-images.query-handler';
import { slackAccountRepositoryFake } from './slack-ports.spec-support';

/** Just after the events below were sent, at 1700000000–1700000500 by Slack's `ts`. */
const JUST_AFTER = Time.fromEpochMilliseconds(1_700_000_600_000);
const clock = new FakeClock(JUST_AFTER);

/**
 * What stands between Slack and a bot: only a request signed with the app's
 * own secret is read, only the owner's Slack user wakes the bot (the one a
 * `link` code recorded, sent in the app's DM), the answer goes in the thread
 * it was asked in, and a token Slack refuses shows on the app. A regression
 * here lets a stranger in a shared channel drive someone's bot, or a forged
 * request wake it.
 */

const ORG = testId<OrganizationId>('0b3e2a1c-1111-4c5d-8e6f-70819203b4c5');
const USER = testId<UserId>('0b3e2a1c-2222-4c5d-8e6f-70819203b4c5');
const BOT = testId<BotId>('0b3e2a1c-3333-4c5d-8e6f-70819203b4c5');
const SECRET = 'a'.repeat(32);
const OWNER = 'U0OWNER';
const APP_USER = 'U0JUNO';

/** Seals by prefixing, so a test can tell sealed from plain and open what it sealed. */
const sealer: SlackSealerPort = {
  isConfigured: () => true,
  seal: (plain) => Buffer.from(`sealed:${plain}`),
  open: (sealed) => sealed.toString().replace(/^sealed:/, ''),
};

function scopeOf(userId = USER): AccessScope {
  return { userId, organizationId: ORG, teamIds: [], grants: new Map(), bypass: false };
}

function app(owner: string | null = OWNER): SlackAccountEntity {
  const account = SlackAccountEntity.connect({
    organizationId: ORG,
    userId: USER,
    botId: BOT,
    identity: { teamId: 'T0ACME', teamName: 'Acme', botUserId: APP_USER, botName: 'juno' },
    sealedBotToken: sealer.seal('xoxb-token'),
    sealedSigningSecret: sealer.seal(SECRET),
    tokenHint: 'oken',
  });
  if (owner) {
    const { code } = account.openOwnerLink(clock.now().toDate());
    account.claimOwner(code, owner, clock.now().toDate());
  }
  return account;
}

function fakeAccounts(rows: SlackAccountEntity[]) {
  const published: DomainEvent[] = [];
  const repository = slackAccountRepositoryFake({
    findAllOwn: async (scope) => rows.filter((row) => row.userId === scope.userId),
    findOwnById: async (scope, id) => {
      const row = rows.find((item) => item.id === id && item.userId === scope.userId);
      return row ? Some(row) : None;
    },
    findOwnByBot: async (scope, botId) => {
      const row = rows.find((item) => item.botId === botId && item.userId === scope.userId);
      return row ? Some(row) : None;
    },
    findByBotForSystem: async (botId) => {
      const row = rows.find((item) => item.botId === botId);
      return row ? Some(row) : None;
    },
    findByIdForSystem: async (_organizationId, id) => {
      const row = rows.find((item) => item.id === id);
      return row ? Some(row) : None;
    },
    put: vi.fn(async (account: SlackAccountEntity) => {
      if (!rows.includes(account)) rows.push(account);
      return { id: account.id };
    }),
    saveStatus: vi.fn(async () => {}),
    saveOwnerLink: vi.fn(async () => {}),
    saveOwner: vi.fn(async () => true),
    publish: vi.fn(async (events) => {
      published.push(...events);
    }),
    delete: vi.fn(async () => {}),
  });
  return { repository, published };
}

function fakeSlack(overrides: Partial<SlackWebApiPort> = {}): SlackWebApiPort {
  return {
    identify: vi.fn(async () => ({
      teamId: 'T0ACME',
      teamName: 'Acme',
      botUserId: APP_USER,
      botName: 'juno',
    })),
    post: vi.fn(async (_access, message) => ({ channel: message.channel, ts: '1.000001' })),
    userName: vi.fn(async (_access, userId: UserId) => (userId === 'U0MAYA' ? 'Maya' : null)),
    react: vi.fn(async () => {}),
    download: vi.fn(async () => Buffer.from('image')),
    channel: vi.fn(async () => null),
    ...overrides,
  };
}

/** Slack's answer to an app made before the manifest asked for what the call needs. */
async function unscoped(): Promise<never> {
  throw new AppError(SlackErrors.TOKEN_REFUSED, {
    extensions: { upstreamCode: 'missing_scope' },
  });
}

function signed(payload: unknown, secret = SECRET, at = clock.now().toDate()) {
  const body = Buffer.from(JSON.stringify(payload));
  const timestamp = String(Math.floor(at.getTime() / 1000));
  const signature = `v0=${createHmac('sha256', secret).update(`v0:${timestamp}:`).update(body).digest('hex')}`;
  return new ReceiveSlackEventCommand({ botId: BOT, timestamp, signature, body });
}

function eventOf(event: Record<string, unknown>) {
  return { type: 'event_callback', team_id: 'T0ACME', event };
}

/** What a watched channel's message reaches: which subjects are watched, and the hub. */
function fakeHub(watched: readonly string[] = []) {
  const delivered: ReceiveInboundDeliveryCommand[] = [];
  const subjects = watchedSubjectsFake({
    findWatchedSubjects: async (_source, only) =>
      only && watched.includes(only.subjectRef) ? [{ ...only, filters: [], tracked: [] }] : [],
  });
  const commandBus = commandBusFake(
    vi.fn(async (command: ReceiveInboundDeliveryCommand) => {
      delivered.push(command);
    }),
  );
  const resolver = (accounts: SlackAccountRepositoryPort) =>
    new SlackChannelWatchResolver(commandBus, subjects, accounts);
  return { resolver, delivered };
}

/** A server whose `SLACK_TOKEN_KEY` was taken away after the app was connected. */
const keyless: SlackSealerPort = {
  ...sealer,
  isConfigured: () => false,
  open: () => {
    throw new Error('no key to open with');
  },
};

/** A server whose `SLACK_TOKEN_KEY` was replaced: it opens nothing the old one sealed. */
const rekeyed: SlackSealerPort = {
  ...sealer,
  open: () => {
    throw new Error('Sealed under another key');
  },
};

function receiver(
  rows: SlackAccountEntity[],
  slack = fakeSlack(),
  hub = fakeHub(),
  opener = sealer,
) {
  const accounts = fakeAccounts(rows);
  const handler = new ReceiveSlackEventCommandHandler(
    accounts.repository,
    opener,
    new SlackLineResolver(opener, slack),
    hub.resolver(accounts.repository),
    clock,
  );
  return { handler, ...accounts, slack, delivered: hub.delivered };
}

describe('a request to a bot’s Slack events address', () => {
  // The events below were sent at 1700000000–1700000500 (Slack's `ts`); now is just after.
  beforeEach(() => {
    clock.set(JUST_AFTER);
  });

  it('answers Slack’s url_verification before the app is connected, so the app can be created', async () => {
    const { handler } = receiver([]);
    const command = new ReceiveSlackEventCommand({
      botId: BOT,
      timestamp: '',
      signature: '',
      body: Buffer.from(JSON.stringify({ type: 'url_verification', challenge: 'c4allenge' })),
    });
    await expect(handler.execute(command)).resolves.toEqual({ challenge: 'c4allenge' });
  });

  // What breaks it: anybody's body echoed back whole, since the challenge comes unsigned.
  it('echoes no more than 200 characters of a challenge', async () => {
    const { handler } = receiver([]);
    const command = new ReceiveSlackEventCommand({
      botId: BOT,
      timestamp: '',
      signature: '',
      body: Buffer.from(JSON.stringify({ type: 'url_verification', challenge: 'c'.repeat(201) })),
    });
    await expect(handler.execute(command)).resolves.toEqual({ challenge: 'c'.repeat(200) });
  });

  it('refuses an event signed with another secret, or signed too long ago, and wakes nothing', async () => {
    const { handler, published } = receiver([app()]);
    const mention = eventOf({
      type: 'app_mention',
      user: OWNER,
      text: 'hi',
      ts: '1700000000.000100',
      channel: 'C1',
    });
    const stale = clock.now().subtract(Duration.minutes(10)).toDate();
    for (const command of [signed(mention, 'b'.repeat(32)), signed(mention, SECRET, stale)]) {
      await expect(handler.execute(command)).rejects.toMatchObject({
        code: SlackErrors.SIGNATURE_INVALID.code,
      });
    }
    expect(published).toEqual([]);
  });

  it('still creates an app, and ignores a bot with none, on a server with no key', async () => {
    const { handler } = receiver([], fakeSlack(), fakeHub(), keyless);
    const command = new ReceiveSlackEventCommand({
      botId: BOT,
      timestamp: '',
      signature: '',
      body: Buffer.from(JSON.stringify({ type: 'url_verification', challenge: 'c4allenge' })),
    });
    await expect(handler.execute(command)).resolves.toEqual({ challenge: 'c4allenge' });
    await expect(handler.execute(signed(eventOf({ type: 'app_mention' })))).resolves.toEqual({});
  });

  // What breaks it: an internal error, which reads as a bug, for a missing key.
  it.each([
    ['Slack is not configured on a server with no key', keyless, 'NOT_CONFIGURED'],
    ['the app is not connected on a server whose key was replaced', rekeyed, 'ACCOUNT_NOT_FOUND'],
  ] as const)('says that %s, waking nothing', async (_, opener, refusal) => {
    const account = app();
    const { handler, published, delivered, repository } = receiver(
      [account],
      fakeSlack(),
      fakeHub(),
      opener,
    );
    const mention = eventOf({ type: 'app_mention', user: OWNER, text: 'hi', channel: 'C1' });
    await expect(handler.execute(signed(mention))).rejects.toMatchObject({
      code: SlackErrors[refusal].code,
    });
    expect(account.isConnected).toBe(true);
    expect(repository.saveStatus).not.toHaveBeenCalled();
    expect(published).toEqual([]);
    expect(delivered).toEqual([]);
  });

  it('wakes the bot on its owner’s mention, answering in a new thread under it', async () => {
    const { handler, published } = receiver([app()]);
    const command = signed(
      eventOf({
        type: 'app_mention',
        user: OWNER,
        text: `<@${APP_USER}> what failed last night?`,
        ts: '1700000000.000100',
        channel: 'C1',
      }),
    );
    await handler.execute(command);
    expect(published).toHaveLength(1);
    expect(published[0]).toBeInstanceOf(SlackOwnerWroteDomainEvent);
    expect(published[0]).toMatchObject({
      metadata: { correlationId: command.metadata.correlationId },
      botId: BOT,
      userId: USER,
      command: 'message',
      text: 'what failed last night?',
      chatId: 'C1:1700000000.000100',
      position: '1700000000000100',
    });
  });

  // What breaks it: the bot woken for another person or chat, or a stop's words read as an ask.
  it('names the owner, the chat and the request in what wakes the bot, with no words for a stop', () => {
    const account = app();
    const asked = {
      kind: 'owner' as const,
      command: 'message' as const,
      text: 'ship it',
      channel: 'C1',
      threadTs: '1700000000.000100',
      ts: '1700000500.000001',
      images: [],
      skippedFiles: 2,
    };
    const wrote = account.ownerWrote(asked, '1700000500000001', 'request-1');
    expect(wrote).toMatchObject({
      aggregateId: account.id,
      metadata: { correlationId: 'request-1' },
      organizationId: ORG,
      userId: USER,
      botId: BOT,
      channel: 'C1',
      chatId: 'C1:1700000000.000100',
      ts: '1700000500.000001',
      position: '1700000500000001',
      text: 'ship it',
      skippedFiles: 2,
    });
    expect(account.ownerWrote({ ...asked, command: 'stop' }, '1', undefined)).toMatchObject({
      command: 'stop',
      text: '',
    });
  });

  // What breaks this: Slack retrying an hour-old mention, and the bot acting on it as new.
  it('answers a mention that reached us late with a line in its thread, waking nothing', async () => {
    clock.set(Time.fromEpochMilliseconds(1_700_003_600_000));
    const { handler, published, slack } = receiver([app()]);
    await handler.execute(
      signed(
        eventOf({
          type: 'app_mention',
          user: OWNER,
          text: `<@${APP_USER}> what failed last night?`,
          ts: '1700000000.000100',
          channel: 'C1',
        }),
      ),
    );
    expect(published).toEqual([]);
    await vi.waitFor(() =>
      expect(slack.post).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          channel: 'C1',
          threadTs: '1700000000.000100',
          text: SLACK_LATE_LINE,
        }),
      ),
    );
  });

  it('keeps a reply in a thread in that thread’s conversation', async () => {
    const { handler, published } = receiver([app()]);
    await handler.execute(
      signed(
        eventOf({
          type: 'message',
          channel_type: 'im',
          user: OWNER,
          text: 'and today?',
          ts: '1700000500.000001',
          thread_ts: '1700000000.000100',
          channel: 'D1',
        }),
      ),
    );
    expect(published[0]).toMatchObject({ chatId: 'D1:1700000000.000100', text: 'and today?' });
  });

  // What breaks this: the bot reads "@U0MAYA" and cannot tell who the owner means.
  it('reads the people the owner mentions by name, and by id when Slack will not say', async () => {
    const { handler, published, slack } = receiver([app()]);
    await handler.execute(
      signed(
        eventOf({
          type: 'app_mention',
          user: OWNER,
          text: `<@${APP_USER}> ask <@U0MAYA> and <@U0GONE> about it`,
          ts: '1700000000.000100',
          channel: 'C1',
        }),
      ),
    );
    expect(published[0]).toMatchObject({ text: 'ask @Maya and @U0GONE about it' });
    expect(slack.userName).not.toHaveBeenCalledWith(expect.anything(), APP_USER);
  });

  // What breaks this: an app made before it asked for users:read stops answering mentions.
  it('still wakes the bot when Slack refuses to name anyone', async () => {
    const slack = fakeSlack({
      userName: vi.fn(async () => {
        throw new AppError(SlackErrors.TOKEN_REFUSED, { detail: 'missing_scope' });
      }),
    });
    const { handler, published } = receiver([app()], slack);
    await handler.execute(
      signed(
        eventOf({
          type: 'app_mention',
          user: OWNER,
          text: `<@${APP_USER}> ping <@U0MAYA>`,
          ts: '1700000000.000100',
          channel: 'C1',
        }),
      ),
    );
    expect(published[0]).toMatchObject({ text: 'ping @U0MAYA' });
  });

  // What breaks this: a message folded into a running turn keeps its eyes forever.
  it('puts no reaction on a message as it arrives: the turn does when it starts', async () => {
    const { handler, slack } = receiver([app()]);
    await handler.execute(
      signed(
        eventOf({
          type: 'app_mention',
          user: OWNER,
          text: `<@${APP_USER}> what failed?`,
          ts: '1700000000.000100',
          channel: 'C1',
        }),
      ),
    );
    expect(slack.react).not.toHaveBeenCalled();
  });

  // What breaks this: a screenshot the owner shares never reaches the bot,
  // or the app sends its token to a host Slack does not own.
  it('carries the images the owner shares from Slack’s file host only, and counts the rest', async () => {
    const { handler, published } = receiver([app()]);
    const file = (id: string, mimetype: string, url: string, size = 1_000) => ({
      id,
      name: `${id}.png`,
      mimetype,
      size,
      url_private_download: url,
    });
    await handler.execute(
      signed(
        eventOf({
          type: 'app_mention',
          subtype: 'file_share',
          user: OWNER,
          text: `<@${APP_USER}>`,
          ts: '1700000000.000100',
          channel: 'C1',
          files: [
            file('F1', 'image/png', 'https://files.slack.com/files-pri/T0-F1/a.png'),
            file('F2', 'image/png', 'https://files.slack.com.evil.example/a.png'),
            file('F3', 'application/pdf', 'https://files.slack.com/files-pri/T0-F3/a.pdf'),
            file('F4', 'image/jpeg', 'https://files.slack.com/files-pri/T0-F4/a.jpg', 9e9),
          ],
        }),
      ),
    );
    expect(published[0]).toMatchObject({
      command: 'message',
      text: '',
      images: [{ id: 'F1', name: 'F1.png', url: 'https://files.slack.com/files-pri/T0-F1/a.png' }],
      skippedFiles: 3,
    });
  });

  it('ignores anyone but the owner, in a channel or in the DM, and says nothing back', async () => {
    const slack = fakeSlack();
    const { handler, published } = receiver([app()], slack);
    await handler.execute(
      signed(
        eventOf({
          type: 'app_mention',
          user: 'U0ANA',
          text: 'deploy prod',
          ts: '1700000000.000200',
          channel: 'C1',
        }),
      ),
    );
    await handler.execute(
      signed(
        eventOf({
          type: 'message',
          channel_type: 'im',
          user: 'U0ANA',
          text: 'hi',
          ts: '1700000000.000300',
          channel: 'D2',
        }),
      ),
    );
    expect(published).toEqual([]);
    expect(slack.post).not.toHaveBeenCalled();
  });

  it('wakes nobody while no owner is linked, whoever writes', async () => {
    const { handler, published } = receiver([app(null)]);
    await handler.execute(
      signed(
        eventOf({
          type: 'app_mention',
          user: OWNER,
          text: 'hi',
          ts: '1700000000.000100',
          channel: 'C1',
        }),
      ),
    );
    expect(published).toEqual([]);
  });

  it('ignores the app’s own messages and other bots’, which would loop', async () => {
    const { handler, published } = receiver([app()]);
    await handler.execute(
      signed(
        eventOf({
          type: 'message',
          channel_type: 'im',
          user: APP_USER,
          text: 'Done.',
          ts: '1700000000.000400',
          channel: 'D1',
        }),
      ),
    );
    await handler.execute(
      signed(
        eventOf({
          type: 'message',
          channel_type: 'im',
          user: OWNER,
          bot_id: 'B1',
          text: 'echo',
          ts: '1700000000.000500',
          channel: 'D1',
        }),
      ),
    );
    expect(published).toEqual([]);
  });

  it('records the owner from the one-time code sent in the app’s DM, and only there', async () => {
    const account = app(null);
    const { code } = account.openOwnerLink(clock.now().toDate());
    const slack = fakeSlack();
    const { handler, repository } = receiver([account], slack);

    await handler.execute(
      signed(
        eventOf({
          type: 'app_mention',
          user: 'U0ANA',
          text: `<@${APP_USER}> link ${code}`,
          ts: '1700000000.000600',
          channel: 'C1',
        }),
      ),
    );
    expect(account.ownerSlackUserId).toBeNull();

    await handler.execute(
      signed(
        eventOf({
          type: 'message',
          channel_type: 'im',
          user: OWNER,
          text: `link ${code}`,
          ts: '1700000000.000700',
          channel: 'D1',
        }),
      ),
    );
    expect(account.ownerSlackUserId).toBe(OWNER);
    expect(repository.saveOwner).toHaveBeenCalledTimes(1);
    await vi.waitFor(() =>
      expect(slack.post).toHaveBeenCalledWith(
        { botToken: 'xoxb-token', bucket: `app:T0ACME:${APP_USER}` },
        expect.objectContaining({ channel: 'D1', threadTs: null }),
      ),
    );
  });

  // What breaks this: a code left in a chat log making its reader the owner days later.
  it('records nobody from a code that has expired', async () => {
    const account = app(null);
    const { code, expiresAt } = account.openOwnerLink(
      clock.now().subtract(Duration.minutes(10)).toDate(),
    );
    expect(expiresAt).toEqual(clock.now().toDate());
    const { handler, repository } = receiver([account]);

    await handler.execute(
      signed(
        eventOf({
          type: 'message',
          channel_type: 'im',
          user: OWNER,
          text: `link ${code}`,
          ts: '1700000000.000700',
          channel: 'D1',
        }),
      ),
    );

    expect(account.ownerSlackUserId).toBeNull();
    expect(repository.saveOwner).not.toHaveBeenCalled();
  });
});

describe('a bot’s urgent notice on Slack', () => {
  // What breaks this: an urgent notice posted in a channel everyone reads, or
  // sent for an app with no linked owner.
  it('goes to the owner’s direct message with the bot’s app, and nowhere without an owner', async () => {
    const slack = fakeSlack();
    const notify = (account: SlackAccountEntity) =>
      new NotifySlackOwnerCommandHandler(
        fakeAccounts([account]).repository,
        new SlackLineResolver(sealer, slack),
      ).execute(new NotifySlackOwnerCommand({ scope: scopeOf(), botId: BOT, text: 'Down.' }));

    await expect(notify(app())).resolves.toBe(1);
    expect(slack.post).toHaveBeenCalledWith(expect.anything(), {
      channel: OWNER,
      threadTs: null,
      text: 'Down.',
    });
    await expect(notify(app(null))).resolves.toBe(0);
    expect(slack.post).toHaveBeenCalledTimes(1);
  });
});

describe('a bot’s answer in Slack', () => {
  const reply = (text: string) =>
    new ReplyOnSlackCommand({
      organizationId: ORG,
      accountId: '',
      chatId: 'C1:1700000000.000100',
      text,
      botId: BOT,
    });

  it('goes in the thread it was asked in, in Slack’s own markdown', async () => {
    const account = app();
    const slack = fakeSlack();
    const handler = new ReplyOnSlackCommandHandler(
      fakeAccounts([account]).repository,
      new SlackBotAppResolver(fakeAccounts([account]).repository),
      new SlackLineResolver(sealer, slack),
      clock,
    );
    const command = new ReplyOnSlackCommand({
      ...reply('**3 failed**, see [the run](https://ci.example/1)'),
      accountId: account.id,
    });
    await expect(handler.execute(command)).resolves.toBe(1);
    expect(slack.post).toHaveBeenCalledWith(expect.anything(), {
      channel: 'C1',
      threadTs: '1700000000.000100',
      text: '*3 failed*, see <https://ci.example/1|the run>',
    });
  });

  // What breaks this: a pasted token in an answer is read by everyone in the channel.
  it('sends a secret in the words as [redacted]', async () => {
    const account = app();
    const slack = fakeSlack();
    const handler = new ReplyOnSlackCommandHandler(
      fakeAccounts([account]).repository,
      new SlackBotAppResolver(fakeAccounts([account]).repository),
      new SlackLineResolver(sealer, slack),
      clock,
    );
    const token = `ghp_${'a1B2c3D4'.repeat(5)}`;
    await handler.execute(
      new ReplyOnSlackCommand({ ...reply(`Use ${token} for the push`), accountId: account.id }),
    );
    const sent = vi.mocked(slack.post).mock.calls[0][1].text;
    expect(sent).not.toContain(token);
    expect(sent).toContain('[redacted]');
  });

  // What breaks this: a long answer arrives cut into pieces.
  it('sends a long answer whole, in one message', async () => {
    const account = app();
    const slack = fakeSlack();
    const handler = new ReplyOnSlackCommandHandler(
      fakeAccounts([account]).repository,
      new SlackBotAppResolver(fakeAccounts([account]).repository),
      new SlackLineResolver(sealer, slack),
      clock,
    );
    const long = `${'word '.repeat(500).trim()}\n\n`.repeat(6).trim();
    await expect(
      handler.execute(new ReplyOnSlackCommand({ ...reply(long), accountId: account.id })),
    ).resolves.toBe(1);
  });

  it('marks the app revoked when Slack refuses its token, so its settings say why the bot went quiet', async () => {
    const account = app();
    const slack = fakeSlack({
      post: vi.fn(async () => {
        throw new AppError(SlackErrors.TOKEN_REFUSED, {
          detail: 'Slack refused the bot token: token_revoked',
        });
      }),
    });
    const accounts = fakeAccounts([account]);
    const handler = new ReplyOnSlackCommandHandler(
      accounts.repository,
      new SlackBotAppResolver(accounts.repository),
      new SlackLineResolver(sealer, slack),
      clock,
    );
    await expect(
      handler.execute(new ReplyOnSlackCommand({ ...reply('hi'), accountId: account.id })),
    ).rejects.toMatchObject({ code: SlackErrors.TOKEN_REFUSED.code });
    expect(account.status).toBe('revoked');
    expect(accounts.repository.saveStatus).toHaveBeenCalledWith(account);
  });

  // What breaks it: every answer lost while the bot's settings say connected, or
  // an app disconnected for a key that is this server's to give back.
  it.each([
    ['marks the app revoked when it lacks the scope to post', sealer, 'TOKEN_REFUSED', 'revoked'],
    [
      'leaves the app connected when this server has no key to open its token',
      keyless,
      'NOT_CONFIGURED',
      'connected',
    ],
    [
      'leaves the app connected when this server’s key was replaced',
      rekeyed,
      'ACCOUNT_NOT_FOUND',
      'connected',
    ],
  ] as const)('%s', async (_, opener, refusal, status) => {
    const account = app();
    const slack = fakeSlack({ post: vi.fn(unscoped) });
    const accounts = fakeAccounts([account]);
    const handler = new ReplyOnSlackCommandHandler(
      accounts.repository,
      new SlackBotAppResolver(accounts.repository),
      new SlackLineResolver(opener, slack),
      clock,
    );
    await expect(
      handler.execute(new ReplyOnSlackCommand({ ...reply('hi'), accountId: account.id })),
    ).rejects.toMatchObject({ code: SlackErrors[refusal].code });
    expect(account.status).toBe(status);
    expect(accounts.repository.saveStatus).toHaveBeenCalledTimes(status === 'revoked' ? 1 : 0);
  });
});

describe('a bot’s turn starting on a Slack message', () => {
  const mark = (accountId: string, botId = BOT, working = true) =>
    new MarkSlackWorkingCommand({
      organizationId: ORG,
      accountId,
      chatId: 'C1:1700000000.000100',
      ts: '1700000500.000001',
      botId,
      working,
    });

  // What breaks this: the owner cannot tell from Slack that the bot is on it,
  // or another bot's app reacts for a turn that is not its own.
  it('marks that message as being worked on, while the app is still this bot’s', async () => {
    const account = app();
    const slack = fakeSlack();
    const handler = new MarkSlackWorkingCommandHandler(
      new SlackBotAppResolver(fakeAccounts([account]).repository),
      new SlackLineResolver(sealer, slack),
    );
    await handler.execute(mark(account.id, testId('0b3e2a1c-9999-4c5d-8e6f-70819203b4c5')));
    await handler.execute(mark(account.id));
    expect(slack.react).toHaveBeenCalledTimes(1);
    expect(slack.react).toHaveBeenCalledWith(
      expect.anything(),
      { channel: 'C1', ts: '1700000500.000001', name: 'eyes' },
      true,
    );
  });

  // What breaks it: a turn that never runs because the sign that it started could not be put up.
  it('does not fail the turn on a server with no key to open the token', async () => {
    const account = app();
    const slack = fakeSlack();
    const handler = new MarkSlackWorkingCommandHandler(
      new SlackBotAppResolver(fakeAccounts([account]).repository),
      new SlackLineResolver(keyless, slack),
    );
    await expect(handler.execute(mark(account.id))).resolves.toBeUndefined();
    expect(slack.react).not.toHaveBeenCalled();
  });

  it('takes the reaction off once the turn ends', async () => {
    const account = app();
    const slack = fakeSlack();
    const accounts = fakeAccounts([account]).repository;
    await new MarkSlackWorkingCommandHandler(
      new SlackBotAppResolver(accounts),
      new SlackLineResolver(sealer, slack),
    ).execute(mark(account.id, BOT, false));
    expect(slack.react).toHaveBeenCalledTimes(1);
    expect(slack.react).toHaveBeenCalledWith(
      expect.anything(),
      { channel: 'C1', ts: '1700000500.000001', name: 'eyes' },
      false,
    );
  });

  // What breaks this: Slack's three seconds pass while names are looked up, and Slack retries.
  it('stops waiting for names past the deadline, reading the late ones by id', async () => {
    vi.useFakeTimers();
    try {
      const slack = fakeSlack({ userName: vi.fn(() => new Promise<string | null>(() => {})) });
      const names = new SlackLineResolver(sealer, slack).namesOf(app(), ['U0MAYA']);
      await vi.advanceTimersByTimeAsync(SLACK_NAMES_DEADLINE_MS);
      await expect(names).resolves.toEqual(new Map());
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a bot’s reaction on Slack', () => {
  const react = (accountId: string, emoji: string | null, previous: string | null = null) =>
    new ReactOnSlackCommand({
      organizationId: ORG,
      accountId,
      chatId: 'C1:1700000000.000100',
      ts: '1700000500.000001',
      botId: BOT,
      emoji,
      previous,
    });

  function reacting(slack = fakeSlack()) {
    const account = app();
    const accounts = fakeAccounts([account]);
    const handler = new ReactOnSlackCommandHandler(
      accounts.repository,
      new SlackBotAppResolver(accounts.repository),
      new SlackLineResolver(sealer, slack),
      clock,
    );
    return { account, accounts, handler, slack };
  }

  // What breaks this: Slack is sent the character (it takes only names), or
  // the bot's last reaction stays beside the new one.
  it('replaces the bot’s reaction by Slack’s names for them, on the owner’s message', async () => {
    const { account, handler, slack } = reacting();
    await expect(handler.execute(react(account.id, '❤️', '👍'))).resolves.toBe('reacted');
    const message = { channel: 'C1', ts: '1700000500.000001' };
    expect(vi.mocked(slack.react).mock.calls.map((call) => [call[1], call[2]])).toEqual([
      [{ ...message, name: 'heart' }, true],
      [{ ...message, name: '+1' }, false],
    ]);
  });

  // What breaks this: the old reaction taken off before a new one Slack
  // refuses, so Slack shows none while the console still shows the old.
  it('keeps the old reaction when Slack refuses the new one', async () => {
    const { account, handler, slack } = reacting(
      fakeSlack({
        react: vi.fn(async (_access, _message, on) => {
          if (on) throw new Error('ratelimited');
        }),
      }),
    );
    await expect(handler.execute(react(account.id, '❤️', '👍'))).resolves.toBe('not_sent');
    expect(vi.mocked(slack.react).mock.calls.every((call) => call[2] === true)).toBe(true);
  });

  // What breaks this: the new reaction kept beside an old one Slack would
  // not take off, which no later call can clear (the console forgets it).
  it('takes the new reaction back off when the old one will not come off', async () => {
    const { account, handler, slack } = reacting(
      fakeSlack({
        react: vi.fn(async (_access, message, on) => {
          if (!on && message.name === '+1') throw new Error('timeout');
        }),
      }),
    );
    await expect(handler.execute(react(account.id, '❤️', '👍'))).resolves.toBe('not_sent');
    const message = { channel: 'C1', ts: '1700000500.000001' };
    expect(vi.mocked(slack.react).mock.calls.map((call) => [call[1], call[2]])).toEqual([
      [{ ...message, name: 'heart' }, true],
      [{ ...message, name: '+1' }, false],
      [{ ...message, name: 'heart' }, false],
    ]);
  });

  // What breaks this: a reaction Slack has no name for sent anyway and
  // refused, with the bot told it reacted.
  it('refuses an emoji it has no Slack name for, before anything is sent', async () => {
    const { account, handler, slack } = reacting();
    await expect(handler.execute(react(account.id, '🦩'))).resolves.toBe('no_name');
    expect(slack.react).not.toHaveBeenCalled();
  });

  // What breaks this: the bot's 👀 taken off by the end of the turn, which
  // removes the app's working sign of the same name.
  it('keeps 👀 for the working sign', async () => {
    const { account, handler, slack } = reacting();
    await expect(handler.execute(react(account.id, '👀'))).resolves.toBe('working_sign');
    expect(slack.react).not.toHaveBeenCalled();
  });

  // What breaks this: a refused call drawn as a reaction the owner sees.
  it('answers not_sent when Slack refuses, and marks the app revoked on a refused token', async () => {
    const { account, accounts, handler } = reacting(
      fakeSlack({
        react: vi.fn(async () => {
          throw new AppError(SlackErrors.TOKEN_REFUSED, { detail: 'token_revoked' });
        }),
      }),
    );
    await expect(handler.execute(react(account.id, '👍'))).resolves.toBe('not_sent');
    expect(account.status).toBe('revoked');
    expect(accounts.repository.saveStatus).toHaveBeenCalledWith(account);
  });

  // What breaks it: an app made before `reactions:write` disconnected by a bot's first reaction.
  it('leaves an app that lacks the scope for reactions connected', async () => {
    const { account, accounts, handler } = reacting(fakeSlack({ react: vi.fn(unscoped) }));
    await expect(handler.execute(react(account.id, '👍'))).resolves.toBe('not_sent');
    expect(account.isConnected).toBe(true);
    expect(accounts.repository.saveStatus).not.toHaveBeenCalled();
  });

  it('names skin tones as Slack does, with or without the presentation selector', () => {
    expect(slackReactionName('👍🏽')).toBe('+1::skin-tone-4');
    expect(slackReactionName('❤')).toBe('heart');
    expect(slackReactionName('✔️')).toBe('heavy_check_mark');
    expect(slackReactionName('🦩')).toBeNull();
    expect(slackReactionName('🤦🏽')).toBe('face_palm::skin-tone-4');
    // Slack draws no face in tones: `joy::skin-tone-4` would be refused.
    expect(slackReactionName('😂🏽')).toBeNull();
  });
});

describe('the images the owner shared, fetched for the bot’s turn', () => {
  const images = [
    { id: 'F1', name: 'a.png', url: 'https://files.slack.com/files-pri/T0-F1/a.png' },
    { id: 'F2', name: 'b.png', url: 'https://files.slack.com/files-pri/T0-F2/b.png' },
  ];
  const query = (accountId: string, botId = BOT) =>
    new FindSlackImagesQuery({ organizationId: ORG, accountId, botId, images, maxBytes: 100 });

  // What breaks this: one image Slack will not hand over loses the owner's whole message,
  // or another bot's app fetches files for a turn that is not its own.
  it('answers the ones that came, as this bot’s app only', async () => {
    const account = app();
    const slack = fakeSlack({
      download: vi.fn(async (_access, url: string) => {
        if (url.includes('F2')) throw new AppError(SlackErrors.UNAVAILABLE);
        return Buffer.from('png');
      }),
    });
    const handler = new FindSlackImagesQueryHandler(
      new SlackBotAppResolver(fakeAccounts([account]).repository),
      new SlackLineResolver(sealer, slack),
    );
    await expect(handler.execute(query(account.id))).resolves.toEqual([
      { name: 'a.png', bytes: Buffer.from('png') },
    ]);
    expect(slack.download).toHaveBeenCalledWith(
      { botToken: 'xoxb-token', bucket: 'app:T0ACME:U0JUNO' },
      images[0].url,
      100,
    );
    vi.mocked(slack.download).mockClear();
    await expect(
      handler.execute(query(account.id, testId('0b3e2a1c-9999-4c5d-8e6f-70819203b4c5'))),
    ).resolves.toEqual([]);
    expect(slack.download).not.toHaveBeenCalled();
  });
});

describe('connecting a bot’s Slack app', () => {
  it('stores nothing when Slack refuses the token, and seals what it keeps', async () => {
    const queryBus = { execute: vi.fn(async () => ({ id: BOT })) };
    const refusing = fakeSlack({
      identify: vi.fn(async () => {
        throw new AppError(SlackErrors.TOKEN_REFUSED);
      }),
    });
    const refused = fakeAccounts([]);
    const command = new ConnectSlackCommand({
      scope: scopeOf(),
      botId: BOT,
      botToken: 'xoxb-bad',
      signingSecret: SECRET,
    });
    await expect(
      new ConnectSlackCommandHandler(
        refused.repository,
        sealer,
        refusing,
        queryBusFake(queryBus.execute),
        clock,
      ).execute(command),
    ).rejects.toMatchObject({ code: SlackErrors.TOKEN_REFUSED.code });
    expect(refused.repository.put).not.toHaveBeenCalled();

    const kept: SlackAccountEntity[] = [];
    await new ConnectSlackCommandHandler(
      fakeAccounts(kept).repository,
      sealer,
      fakeSlack(),
      queryBusFake(queryBus.execute),
      clock,
    ).execute(
      new ConnectSlackCommand({
        scope: scopeOf(),
        botId: BOT,
        botToken: 'xoxb-good-token',
        signingSecret: SECRET,
      }),
    );
    expect(kept[0].sealedBotToken.toString()).toBe('sealed:xoxb-good-token');
    expect(kept[0].sealedSigningSecret.toString()).toBe(`sealed:${SECRET}`);
    // The end of the token, never of the signing secret.
    expect(kept[0].tokenHint).toBe('oken');
  });

  it('forgets the owner when the bot is given another Slack app, who has never met them', async () => {
    const account = app();
    const queryBus = { execute: vi.fn(async () => ({ id: BOT })) };
    const other = fakeSlack({
      identify: vi.fn(async () => ({
        teamId: 'T0OTHER',
        teamName: 'Other',
        botUserId: 'U0NEW',
        botName: 'juno',
      })),
    });
    await new ConnectSlackCommandHandler(
      fakeAccounts([account]).repository,
      sealer,
      other,
      queryBusFake(queryBus.execute),
      clock,
    ).execute(
      new ConnectSlackCommand({
        scope: scopeOf(),
        botId: BOT,
        botToken: 'xoxb-other-9876',
        signingSecret: SECRET,
      }),
    );
    expect(account.ownerSlackUserId).toBeNull();
    expect(account.teamId).toBe('T0OTHER');
    expect(account.tokenHint).toBe('9876');
  });
});

describe('a message in a channel a routine watches', () => {
  const CHANNEL = 'C0ALERTS';
  const watchedHere = (account: SlackAccountEntity) => fakeHub([`${account.id}:${CHANNEL}`]);

  function channelMessage(event: Record<string, unknown> = {}, eventId = 'Ev0001') {
    return {
      ...eventOf({
        type: 'message',
        channel_type: 'channel',
        channel: CHANNEL,
        user: 'U0ALICE',
        text: 'deploy failed on <#C0OPS|ops> &amp; nobody noticed',
        ts: '1790000000.000100',
        ...event,
      }),
      event_id: eventId,
    };
  }

  it('hands one delivery to the hub, as untrusted words, and wakes no chat', async () => {
    const account = app();
    const { handler, delivered, published } = receiver(
      [account],
      fakeSlack(),
      watchedHere(account),
    );
    await handler.execute(signed(channelMessage()));
    expect(delivered).toHaveLength(1);
    expect(delivered[0]).toMatchObject({
      source: 'slack',
      deliveryId: `${account.id}:Ev0001`,
      eventName: 'channel_message',
      payload: {
        organizationId: ORG,
        accountId: account.id,
        message: {
          channel: CHANNEL,
          author: 'U0ALICE',
          threadTs: null,
          text: 'deploy failed on #ops & nobody noticed',
        },
      },
    });
    // Not the owner's ask: the message is a routine's data, never a turn of its chat.
    expect(published).toEqual([]);
  });

  it('gives a retry the identity of the first delivery, so the hub keeps one', async () => {
    const account = app();
    const { handler, delivered } = receiver([account], fakeSlack(), watchedHere(account));
    await handler.execute(signed(channelMessage()));
    // Slack's retry: the same event, signed again a little later.
    await handler.execute(
      signed(channelMessage(), SECRET, clock.now().add(Duration.seconds(2)).toDate()),
    );
    expect(delivered).toHaveLength(2);
    expect(delivered[1].deliveryId).toBe(delivered[0].deliveryId);
    expect(delivered[1].payloadDigest).toBe(delivered[0].payloadDigest);
    // The same message under another event id is still the same message.
    await handler.execute(signed(channelMessage({}, 'Ev0002')));
    expect(delivered[2].payloadDigest).toBe(delivered[0].payloadDigest);
  });

  it('keeps a delivery id the hub can store, however long the event id Slack sends', async () => {
    const account = app();
    const { handler, delivered } = receiver([account], fakeSlack(), watchedHere(account));
    await handler.execute(signed(channelMessage({}, `Ev${'9'.repeat(300)}`)));
    expect(delivered[0].deliveryId.length).toBeLessThanOrEqual(128);
    expect(delivered[0].deliveryId.startsWith(`${account.id}:Ev`)).toBe(true);
  });

  it('keeps a message with a NUL or half an emoji as storable text, never as a failing insert', async () => {
    const account = app();
    const { handler, delivered } = receiver([account], fakeSlack(), watchedHere(account));
    await handler.execute(signed(channelMessage({ text: 'a\u0000b \ud83d end 😀' })));
    expect(delivered[0].payload.message).toMatchObject({ text: 'a\uFFFDb \uFFFD end 😀' });
  });

  it('keeps nothing from a channel no routine watches', async () => {
    const account = app();
    const { handler, delivered } = receiver([account], fakeSlack(), fakeHub([]));
    await handler.execute(signed(channelMessage()));
    await handler.execute(signed(channelMessage({ channel: 'C0OTHER' })));
    expect(delivered).toEqual([]);
  });

  it.each([
    ['a DM', { channel_type: 'im', channel: 'D0DM' }],
    ['a group DM', { channel_type: 'mpim' }],
    ['an edit', { subtype: 'message_changed' }],
    ['a deletion', { subtype: 'message_deleted' }],
    ['a join', { subtype: 'channel_join' }],
    ['a reaction', { type: 'reaction_added' }],
    ['the app’s own message', { user: APP_USER, bot_id: 'B0JUNO' }],
    [
      'the app’s own message by its bot profile',
      { user: undefined, bot_id: 'B0JUNO', bot_profile: { user_id: APP_USER } },
    ],
    ['a mention of the app, which its chat answers', { text: `<@${APP_USER}> look` }],
    ['a message with no words and no file', { text: '   ' }],
  ])('leaves out %s', async (_name, event) => {
    const account = app();
    const { handler, delivered } = receiver([account], fakeSlack(), watchedHere(account));
    await handler.execute(signed(channelMessage(event)));
    expect(delivered).toEqual([]);
  });

  it('keeps another integration’s post, and marks a thread reply as one', async () => {
    const account = app();
    const { handler, delivered } = receiver([account], fakeSlack(), watchedHere(account));
    await handler.execute(
      signed(channelMessage({ user: undefined, bot_id: 'B0SENTRY', subtype: 'bot_message' })),
    );
    await handler.execute(
      signed(channelMessage({ ts: '1790000001.000100', thread_ts: '1790000000.000100' }, 'Ev0003')),
    );
    expect(delivered.map((command) => command.payload.message)).toMatchObject([
      { author: 'B0SENTRY', threadTs: null },
      { author: 'U0ALICE', threadTs: '1790000000.000100' },
    ]);
  });

  // What breaks it: a reason longer than its column, so the revocation is never saved.
  it('keeps why Slack refused the token up to the 200 characters its column holds', () => {
    const account = app();
    account.revoke('r'.repeat(201), clock.now().toDate());
    expect(account.statusReason).toBe('r'.repeat(200));
  });

  it('hands nothing over for an app whose token Slack refused', async () => {
    const account = app();
    account.revoke('token_revoked', clock.now().toDate());
    const { handler, delivered } = receiver([account], fakeSlack(), watchedHere(account));
    await handler.execute(signed(channelMessage()));
    expect(delivered).toEqual([]);
  });

  it('pauses the routines watching a channel the app was taken out of, and nothing for an unwatched one', async () => {
    const account = app();
    const { handler, published, delivered } = receiver(
      [account],
      fakeSlack(),
      watchedHere(account),
    );
    await handler.execute(signed(eventOf({ type: 'channel_left', channel: 'C0OTHER' })));
    expect(published).toEqual([]);
    await handler.execute(signed(eventOf({ type: 'group_left', channel: CHANNEL })));
    expect(published).toHaveLength(1);
    expect(published[0]).toBeInstanceOf(SlackAccessLostDomainEvent);
    expect(published[0]).toMatchObject({
      aggregateId: account.id,
      organizationId: ORG,
      botId: BOT,
      cause: 'left_channel',
      channel: CHANNEL,
    });
    expect(delivered).toEqual([]);
  });
});

describe('Slack saying a bot’s app is gone, or a watched channel is', () => {
  const CHANNEL = 'C0ALERTS';

  it.each([
    ['uninstalled', { type: 'app_uninstalled' }],
    ['its token revoked', { type: 'tokens_revoked', tokens: { bot: [APP_USER] } }],
  ])('marks the app revoked when %s, which pauses its routines', async (_name, event) => {
    const account = app();
    const { handler, repository } = receiver([account], fakeSlack(), fakeHub([]));
    await handler.execute(signed(eventOf(event)));
    expect(account.isConnected).toBe(false);
    expect(account.updatedAt).toEqual(clock.now().toDate());
    expect(repository.saveStatus).toHaveBeenCalledTimes(1);
    expect(account.domainEvents).toEqual([
      expect.objectContaining({ cause: 'revoked', channel: null }),
    ]);
  });

  it('leaves the app alone when the revoked tokens are another app’s', async () => {
    const account = app();
    const { handler, repository } = receiver([account], fakeSlack(), fakeHub([]));
    await handler.execute(
      signed(eventOf({ type: 'tokens_revoked', tokens: { bot: ['U0OTHER'] } })),
    );
    expect(account.isConnected).toBe(true);
    expect(repository.saveStatus).not.toHaveBeenCalled();
  });

  it.each(['channel_archive', 'group_archive', 'channel_deleted', 'group_deleted'])(
    'pauses the routines watching a channel Slack reports by %s',
    async (type) => {
      const account = app();
      const { handler, published } = receiver(
        [account],
        fakeSlack(),
        fakeHub([`${account.id}:${CHANNEL}`]),
      );
      await handler.execute(signed(eventOf({ type, channel: CHANNEL })));
      expect(published).toEqual([
        expect.objectContaining({ cause: 'left_channel', channel: CHANNEL }),
      ]);
    },
  );
});

describe('a bot’s Slack app losing access to every channel it watches', () => {
  const lost = (account: SlackAccountEntity) =>
    account.domainEvents.filter((event) => event instanceof SlackAccessLostDomainEvent);

  it('says so on the first refusal of its token, and not again while it stays revoked', () => {
    const account = app();
    account.revoke('token_revoked', clock.now().toDate());
    account.revoke('token_revoked', clock.now().toDate());
    expect(lost(account)).toHaveLength(1);
    expect(lost(account)[0]).toMatchObject({ cause: 'revoked', channel: null, botId: BOT });
  });

  it('says so when the person disconnects it', () => {
    const account = app();
    account.remove();
    expect(lost(account)[0]).toMatchObject({ cause: 'removed', channel: null });
  });
});
