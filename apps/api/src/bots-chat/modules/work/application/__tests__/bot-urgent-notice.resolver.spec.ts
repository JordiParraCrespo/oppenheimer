/**
 * Where an urgent notice goes besides the Inbox: the chat its bot's settings
 * chose, and no other. What breaks this: a notice sent to another channel than
 * the owner picked, or one no chat took told as sent. Each channel's own send is
 * its module's spec.
 */
import { emptyScope } from '@oppenheimer/backend-authz';
import { testId } from '../../../../../__tests__/ids.spec-support';
import { commandBusFake, queryBusFake } from '../../../../../__tests__/nest-fakes.spec-support';
import { NotifySlackOwnerCommand } from '../../../../../slack/commands/notify-slack-owner/notify-slack-owner.command';
import { NotifyTelegramOwnerCommand } from '../../../../../telegram/commands/notify-telegram-owner/notify-telegram-owner.command';
import { NotifyWhatsappOwnerCommand } from '../../../../../whatsapp/commands/notify-whatsapp-owner/notify-whatsapp-owner.command';
import { botOf } from '../../../../__tests__/bot-entities.spec-support';
import { BotUrgentNoticeResolver } from '../notices/bot-urgent-notice.resolver';

const owner = emptyScope(testId('owner-1'), testId('org-1'));

function setup(urgentNoticesTo: 'telegram' | 'whatsapp' | 'slack' | null, chatsReached = 1) {
  const send = vi.fn(async (_command: unknown) => chatsReached);
  const resolver = new BotUrgentNoticeResolver(
    queryBusFake(vi.fn(async () => botOf({ id: testId('bot-1'), urgentNoticesTo }))),
    commandBusFake(send),
  );
  return { send, notify: () => resolver.send(owner, testId('bot-1'), 'The build is red') };
}

describe('BotUrgentNoticeResolver', () => {
  it.each([
    ['telegram', NotifyTelegramOwnerCommand],
    ['whatsapp', NotifyWhatsappOwnerCommand],
    ['slack', NotifySlackOwnerCommand],
  ] as const)(
    'sends to the owner on %s when the bot’s settings chose it',
    async (channel, command) => {
      const { send, notify } = setup(channel);

      await expect(notify()).resolves.toEqual({ kind: 'sent', channel });

      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.calls[0][0]).toBeInstanceOf(command);
      expect(send.mock.calls[0][0]).toMatchObject({
        scope: owner,
        botId: 'bot-1',
        text: 'The build is red',
      });
    },
  );

  it('says a channel where no chat took it is unreachable', async () => {
    await expect(setup('slack', 0).notify()).resolves.toEqual({
      kind: 'unreachable',
      channel: 'slack',
    });
  });

  it('sends nothing for a bot with no channel chosen', async () => {
    const { send, notify } = setup(null);
    await expect(notify()).resolves.toEqual({ kind: 'off' });
    expect(send).not.toHaveBeenCalled();
  });
});
