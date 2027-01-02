import { emptyScope } from '@oppenheimer/backend-authz';
import { AppError, Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { testId } from '../../__tests__/ids.spec-support';
import { queryBusFake } from '../../__tests__/nest-fakes.spec-support';
import { SlackBotAppResolver } from '../application/slack-bot-app.resolver';
import { SlackLineResolver } from '../application/slack-line.resolver';
import { ConnectSlackCommand } from '../commands/connect-slack/connect-slack.command';
import { ConnectSlackCommandHandler } from '../commands/connect-slack/connect-slack.command-handler';
import { OpenSlackOwnerLinkCommand } from '../commands/open-slack-owner-link/open-slack-owner-link.command';
import { OpenSlackOwnerLinkCommandHandler } from '../commands/open-slack-owner-link/open-slack-owner-link.command-handler';
import { ReactOnSlackCommand } from '../commands/react-on-slack/react-on-slack.command';
import { ReactOnSlackCommandHandler } from '../commands/react-on-slack/react-on-slack.command-handler';
import { ReplyOnSlackCommand } from '../commands/reply-on-slack/reply-on-slack.command';
import { ReplyOnSlackCommandHandler } from '../commands/reply-on-slack/reply-on-slack.command-handler';
import { SlackErrors } from '../domain/slack.errors';
import { SlackAccountEntity } from '../domain/slack-account.entity';
import {
  slackAccountRepositoryFake,
  slackSealerFake,
  slackWebApiFake,
} from './slack-ports.spec-support';

/**
 * A Slack app's changes are dated by the module's clock, and a refused token
 * says why in Slack's words. What breaks it: a change that keeps the app's old
 * date, a code that expires by another clock, or a revoked app with no reason.
 */
const NOW = Time.fromDate(new Date('2026-12-01T12:00:00.000Z'));
const clock = new FakeClock(NOW);
const scope = emptyScope(testId('ana'), testId('org-1'));
const IDENTITY = { teamId: 'T1', teamName: 'Acme', botUserId: 'U1', botName: 'juno' };

const app = () =>
  SlackAccountEntity.connect({
    organizationId: testId('org-1'),
    userId: testId('ana'),
    botId: testId('bot-1'),
    identity: IDENTITY,
    sealedBotToken: Buffer.from('token'),
    sealedSigningSecret: Buffer.from('secret'),
    tokenHint: 'oken',
  });

const sealer = slackSealerFake({
  isConfigured: () => true,
  seal: (text) => Buffer.from(text),
  open: (sealed) => sealed.toString(),
});

function accountsHolding(held: SlackAccountEntity) {
  return slackAccountRepositoryFake({
    findOwnById: async () => Some(held),
    findByIdForSystem: async () => Some(held),
    findOwnByBot: async () => Some(held),
    put: async ({ id }) => ({ id }),
    saveOwnerLink: async () => undefined,
    saveStatus: async () => undefined,
  });
}

const refusing = (detail?: string) => async () => {
  throw new AppError(SlackErrors.TOKEN_REFUSED, { detail });
};

describe('the date of a Slack app’s change', () => {
  it('is when its credentials were replaced', async () => {
    const held = app();
    const slack = slackWebApiFake({ identify: async () => IDENTITY });

    await new ConnectSlackCommandHandler(
      accountsHolding(held),
      sealer,
      slack,
      queryBusFake(async () => undefined),
      clock,
    ).execute(
      new ConnectSlackCommand({
        scope,
        botId: testId('bot-1'),
        botToken: 'xoxb-2',
        signingSecret: 's2',
      }),
    );

    expect(held.sealedBotToken.toString()).toBe('xoxb-2');
    expect(held.updatedAt).toEqual(NOW.toDate());
  });

  // What breaks it: a first connection taken for a reconnection.
  it('connects a bot with no app yet as a new one', async () => {
    const accounts = slackAccountRepositoryFake({
      findOwnByBot: async () => None,
      put: async ({ id }) => ({ id }),
    });
    const id = await new ConnectSlackCommandHandler(
      accounts,
      sealer,
      slackWebApiFake({ identify: async () => IDENTITY }),
      queryBusFake(async () => undefined),
      clock,
    ).execute(
      new ConnectSlackCommand({
        scope,
        botId: testId('bot-1'),
        botToken: 'xoxb-1',
        signingSecret: 's1',
      }),
    );
    expect(accounts.put).toHaveBeenCalledWith(expect.objectContaining({ id, botId: 'bot-1' }));
  });

  it('is what the owner’s code is counted from: ten minutes on, it is refused', async () => {
    const held = app();

    const { message, expiresAt } = await new OpenSlackOwnerLinkCommandHandler(
      accountsHolding(held),
      clock,
    ).execute(new OpenSlackOwnerLinkCommand({ scope, accountId: held.id }));

    expect(expiresAt).toEqual(NOW.add(Duration.minutes(10)).toDate());
    const code = message.replace('link ', '');
    expect(held.claimOwner(code, 'U0ANA', expiresAt)).toBe(false);
    expect(held.claimOwner(code, 'U0ANA', NOW.toDate())).toBe(true);
  });

  it.each([
    ['in Slack’s words', 'token_revoked', 'token_revoked'],
    ['in ours when Slack gives none', undefined, SlackErrors.TOKEN_REFUSED.message],
  ])('is when Slack refused its token, said %s', async (_, detail, statusReason) => {
    const about = {
      organizationId: testId<OrganizationId>('org-1'),
      chatId: 'C1:1700000000.000100',
      botId: testId<BotId>('bot-1'),
    };
    const [replied, reacted] = [app(), app()];
    const slack = slackWebApiFake({ post: refusing(detail), react: refusing(detail) });
    const lines = new SlackLineResolver(sealer, slack);
    const [replying, reacting] = [accountsHolding(replied), accountsHolding(reacted)];

    await expect(
      new ReplyOnSlackCommandHandler(
        replying,
        new SlackBotAppResolver(replying),
        lines,
        clock,
      ).execute(new ReplyOnSlackCommand({ ...about, accountId: replied.id, text: 'hi' })),
    ).rejects.toMatchObject({ code: SlackErrors.TOKEN_REFUSED.code });
    await new ReactOnSlackCommandHandler(
      reacting,
      new SlackBotAppResolver(reacting),
      lines,
      clock,
    ).execute(
      new ReactOnSlackCommand({
        ...about,
        accountId: reacted.id,
        ts: '1700000500.000001',
        emoji: '👍',
        previous: null,
      }),
    );

    const refused = { status: 'revoked', statusReason, updatedAt: NOW.toDate() };
    expect(replied).toMatchObject(refused);
    expect(reacted).toMatchObject(refused);
  });
});
