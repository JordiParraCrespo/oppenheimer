import { Logger } from '@nestjs/common';
import { AppError } from '@oppenheimer/backend-core';
import type { OrganizationId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { testId } from '../../../../__tests__/ids.spec-support';
import {
  slackAccountRepositoryFake,
  slackWebApiFake,
} from '../../../__tests__/slack-ports.spec-support';
import { SlackErrors } from '../../../domain/slack.errors';
import { SlackAccountEntity } from '../../../domain/slack-account.entity';
import type { SlackSealerPort } from '../../../infrastructure/slack-sealer.port';
import type { SlackChannelInfo, SlackWebApiPort } from '../../../infrastructure/slack-web-api.port';
import { CheckSlackChannelsQuery } from '../check-slack-channels.query';
import { CheckSlackChannelsQueryHandler } from '../check-slack-channels.query-handler';

const NOW = new Date('2026-12-01T12:00:00.000Z');

/**
 * Whether a bot's Slack app can read the channels a routine watches, the one
 * answer the save and the run's start both go by. What breaks this: a routine
 * saved on a channel the app is not in (it would never fire, silently), a
 * revoked app or an app without the channel scopes read as fine, another
 * workspace's app answering for this one, or the check marking an account
 * revoked behind the reply path's back. All data here is synthetic.
 */
const ORG = testId<OrganizationId>('org-1');

const sealer: SlackSealerPort = {
  isConfigured: () => true,
  seal: (plain) => Buffer.from(`sealed:${plain}`),
  open: (sealed) => sealed.toString().replace(/^sealed:/, ''),
};

/** A server whose key was taken away after the app was connected. */
const keyless: SlackSealerPort = { ...sealer, isConfigured: () => false };

/** A server whose key was replaced: it opens nothing the old one sealed. */
const rekeyed: SlackSealerPort = {
  ...sealer,
  open: () => {
    throw new Error('Sealed under another key');
  },
};

function app(organizationId = ORG): SlackAccountEntity {
  return SlackAccountEntity.connect({
    organizationId,
    userId: testId('user-1'),
    botId: testId('bot-1'),
    identity: { teamId: 'T0ACME', teamName: 'Acme', botUserId: 'U0JUNO', botName: 'juno' },
    sealedBotToken: sealer.seal('xoxb-token'),
    sealedSigningSecret: sealer.seal('a'.repeat(32)),
    tokenHint: 'oken',
  });
}

function channelInfo(overrides: Partial<SlackChannelInfo> = {}): SlackChannelInfo {
  return {
    id: 'C0ALERTS',
    name: 'alerts',
    isMember: true,
    isArchived: false,
    isChannel: true,
    ...overrides,
  };
}

function handlerWith(
  account: SlackAccountEntity | null,
  channel: SlackWebApiPort['channel'],
  opener = sealer,
) {
  const accounts = slackAccountRepositoryFake({
    findByBotForSystem: vi.fn(async () => (account ? Some(account) : None)),
  });
  const slack = slackWebApiFake({ channel: vi.fn(channel) });
  const query = (channels: string[]) =>
    new CheckSlackChannelsQueryHandler(accounts, opener, slack).execute(
      new CheckSlackChannelsQuery({ organizationId: ORG, botId: testId('bot-1'), channels }),
    );
  return { query, slack };
}

describe('CheckSlackChannelsQueryHandler', () => {
  it('reads a channel the app is in as readable, on the app’s own token and bucket', async () => {
    const account = app();
    const { query, slack } = handlerWith(account, async () => channelInfo());
    await expect(query(['C0ALERTS'])).resolves.toEqual({
      accountId: account.id,
      channels: [{ channel: 'C0ALERTS', name: 'alerts', access: 'readable' }],
    });
    expect(slack.channel).toHaveBeenCalledWith(
      { botToken: 'xoxb-token', bucket: 'app:T0ACME:U0JUNO' },
      'C0ALERTS',
    );
  });

  it('says why a channel cannot be watched: not in it, archived, a DM, or none by that id', async () => {
    const answers: Record<string, SlackChannelInfo | null> = {
      C0OUT: channelInfo({ id: 'C0OUT', isMember: false }),
      C0OLD: channelInfo({ id: 'C0OLD', isArchived: true }),
      C0DM: channelInfo({ id: 'C0DM', isChannel: false }),
      C0GONE: null,
    };
    const { query } = handlerWith(app(), async (_access, id) => answers[id] ?? null);
    const check = await query(Object.keys(answers));
    expect(check.channels.map((channel) => channel.access)).toEqual([
      'not_in_channel',
      'archived',
      'not_a_channel',
      'not_found',
    ]);
  });

  it('reads a refused token as revoked and an app without the channel scopes as missing_scope', async () => {
    const refusal = (upstreamCode: string) =>
      new AppError(SlackErrors.TOKEN_REFUSED, { extensions: { upstreamCode } });
    const account = app();
    const scopes = handlerWith(account, async () => {
      throw refusal('missing_scope');
    });
    const lacking = { channel: 'C0ALERTS', name: null, access: 'missing_scope' };
    expect((await scopes.query(['C0ALERTS'])).channels).toEqual([lacking]);
    const revoked = handlerWith(account, async () => {
      throw refusal('token_revoked');
    });
    expect((await revoked.query(['C0ALERTS'])).channels[0].access).toBe('revoked');
    // The check only reads: the reply path is the one that records a revoked app.
    expect(account.isConnected).toBe(true);
  });

  it.each([
    ['on a server with a key', sealer],
    ['on one with none', keyless],
  ])(
    'asks Slack nothing for a bot with no app, another workspace’s app, or a revoked one, %s',
    async (_, opener) => {
      const revokedApp = app();
      revokedApp.revoke('token_revoked', NOW);
      for (const [account, access] of [
        [null, 'no_app'],
        [app(testId('org-2')), 'no_app'],
        [revokedApp, 'revoked'],
      ] as const) {
        const { query, slack } = handlerWith(account, async () => channelInfo(), opener);
        const check = await query(['C0ALERTS']);
        expect(check.channels).toEqual([{ channel: 'C0ALERTS', name: null, access }]);
        expect(slack.channel).not.toHaveBeenCalled();
      }
    },
  );

  // What breaks it: an internal error for a server whose key was taken away or replaced.
  it.each([
    ['Slack is not configured on a server with no key', keyless, 'NOT_CONFIGURED'],
    ['the app is not connected on a server whose key was replaced', rekeyed, 'ACCOUNT_NOT_FOUND'],
  ] as const)('says that %s, asking nothing', async (_, opener, refusal) => {
    const account = app();
    const { query, slack } = handlerWith(account, async () => channelInfo(), opener);
    await expect(query(['C0ALERTS'])).rejects.toMatchObject({ code: SlackErrors[refusal].code });
    expect(slack.channel).not.toHaveBeenCalled();
    expect(account.isConnected).toBe(true);
  });

  it('says to connect the app again, and logs which one did not open and why, never its token', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const account = app();
    const { query } = handlerWith(account, async () => channelInfo(), rekeyed);

    await expect(query(['C0ALERTS'])).rejects.toMatchObject({
      detail: expect.stringContaining('connect it again'),
    });
    expect(warn.mock.calls).toEqual([
      [
        {
          message: 'A Slack secret could not be opened; the app must be connected again',
          accountId: account.id,
          botId: 'bot-1',
          reason: 'Sealed under another key',
        },
      ],
    ]);
    warn.mockRestore();
  });

  it('lets Slack being down surface as itself, for the save to answer or the run to retry', async () => {
    const { query } = handlerWith(app(), async () => {
      throw new AppError(SlackErrors.UNAVAILABLE, { detail: 'Slack did not answer' });
    });
    await expect(query(['C0ALERTS'])).rejects.toMatchObject({ code: SlackErrors.UNAVAILABLE.code });
  });
});
