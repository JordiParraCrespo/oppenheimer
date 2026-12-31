import { newId } from '@oppenheimer/backend-ddd';
import type { BotId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { testId } from '../../../../__tests__/ids.spec-support';
import { botRepositoryFake } from '../../../__tests__/bots-ports.spec-support';
import { storedBot } from '../../../__tests__/stored-bot.spec-support';
import type { BotRepositoryPort } from '../../../database/bot.repository.port';
import type { BotHomeBundlesPort } from '../../../infrastructure/bot-home-bundles.port';
import { KeepBotHomeCommand } from '../keep-bot-home.command';
import { KeepBotHomeCommandHandler } from '../keep-bot-home.command-handler';

/**
 * Who may keep a bot's home: its home host alone. Any other host writing it
 * would replace the home the bot moves with.
 */
const botId = newId<BotId>();

function setup() {
  const bots = {
    findForHomeHost: vi.fn<BotRepositoryPort['findForHomeHost']>(async (hostId, id) =>
      hostId === 'host-1' && id === botId
        ? Some(storedBot({ id: botId, homeHostId: testId('host-1') }))
        : None,
    ),
  } satisfies Pick<BotRepositoryPort, 'findForHomeHost'>;
  const bundles = {
    keep: vi.fn<BotHomeBundlesPort['keep']>(async () => {}),
    find: vi.fn<BotHomeBundlesPort['find']>(async () => undefined),
    digest: vi.fn<BotHomeBundlesPort['digest']>(async () => undefined),
  } satisfies BotHomeBundlesPort;
  return { bundles, handler: new KeepBotHomeCommandHandler(botRepositoryFake(bots), bundles) };
}

describe('keeping a bot’s home off its host', () => {
  it('keeps what its home host sends', async () => {
    const { bundles, handler } = setup();

    await handler.execute(
      new KeepBotHomeCommand({ hostId: testId('host-1'), botId, bundle: Buffer.from('history') }),
    );

    expect(bundles.keep).toHaveBeenCalledWith(botId, Buffer.from('history'));
  });

  it('refuses a host the bot does not live on as if there were no bot', async () => {
    const { bundles, handler } = setup();

    await expect(
      handler.execute(
        new KeepBotHomeCommand({ hostId: testId('host-2'), botId, bundle: Buffer.from('x') }),
      ),
    ).rejects.toMatchObject({ code: 'BOTS_001' });
    expect(bundles.keep).not.toHaveBeenCalled();
  });
});
