import { randomUUID } from 'node:crypto';
import { None, Some } from 'oxide.ts';
import type { BotRepositoryPort } from '../../../database/bot.repository.port';
import type { BotHomeBundlesPort } from '../../../infrastructure/bot-home-bundles.port';
import { FindBotHomeQuery } from '../find-bot-home.query';
import { FindBotHomeQueryHandler } from '../find-bot-home.query-handler';

/**
 * Who may fetch a bot's home: its current home host alone. The host it left
 * reading it would get the files of a bot it no longer runs.
 */
const botId = randomUUID();

function setup(kept: Buffer | undefined) {
  const bots = {
    findForHomeHost: vi.fn<BotRepositoryPort['findForHomeHost']>(async (hostId, id) =>
      hostId === 'host-1' && id === botId ? Some({ id: botId } as never) : None,
    ),
  } satisfies Pick<BotRepositoryPort, 'findForHomeHost'>;
  const bundles = {
    keep: vi.fn<BotHomeBundlesPort['keep']>(async () => {}),
    find: vi.fn<BotHomeBundlesPort['find']>(async () => kept),
  } satisfies BotHomeBundlesPort;
  return { bundles, handler: new FindBotHomeQueryHandler(bots as never, bundles) };
}

describe('fetching a bot’s home kept off its host', () => {
  it('answers its home host what was kept, and nothing when none was', async () => {
    await expect(
      setup(Buffer.from('history')).handler.execute(
        new FindBotHomeQuery({ hostId: 'host-1', botId }),
      ),
    ).resolves.toEqual(Buffer.from('history'));
    await expect(
      setup(undefined).handler.execute(new FindBotHomeQuery({ hostId: 'host-1', botId })),
    ).resolves.toBeUndefined();
  });

  it('refuses a host the bot does not live on as if there were no bot', async () => {
    const { bundles, handler } = setup(Buffer.from('history'));

    await expect(
      handler.execute(new FindBotHomeQuery({ hostId: 'host-2', botId })),
    ).rejects.toMatchObject({ code: 'BOTS_001' });
    expect(bundles.find).not.toHaveBeenCalled();
  });
});
