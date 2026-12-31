import { newId } from '@oppenheimer/backend-ddd';
import type { BotId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { testId } from '../../../../__tests__/ids.spec-support';
import { botRepositoryFake } from '../../../__tests__/bots-ports.spec-support';
import { storedBot } from '../../../__tests__/stored-bot.spec-support';
import type { BotRepositoryPort } from '../../../database/bot.repository.port';
import type { BotHomeBundlesPort } from '../../../infrastructure/bot-home-bundles.port';
import { FindBotHomeQuery } from '../find-bot-home.query';
import { FindBotHomeQueryHandler } from '../find-bot-home.query-handler';

/**
 * Who may fetch a bot's home: its current home host alone. The host it left
 * reading it would get the files of a bot it no longer runs.
 */
const botId = newId<BotId>();

function setup(kept: Buffer | undefined, digest = kept ? 'abc' : undefined) {
  const bots = {
    findForHomeHost: vi.fn<BotRepositoryPort['findForHomeHost']>(async (hostId, id) =>
      hostId === 'host-1' && id === botId
        ? Some(storedBot({ id: botId, homeHostId: testId('host-1') }))
        : None,
    ),
  } satisfies Pick<BotRepositoryPort, 'findForHomeHost'>;
  const bundles = {
    keep: vi.fn<BotHomeBundlesPort['keep']>(async () => {}),
    find: vi.fn<BotHomeBundlesPort['find']>(async () => kept),
    digest: vi.fn<BotHomeBundlesPort['digest']>(async () => digest),
  } satisfies BotHomeBundlesPort;
  return { bundles, handler: new FindBotHomeQueryHandler(botRepositoryFake(bots), bundles) };
}

describe('fetching a bot’s home kept off its host', () => {
  it('answers its home host what was kept, and nothing when none was', async () => {
    await expect(
      setup(Buffer.from('history')).handler.execute(
        new FindBotHomeQuery({ hostId: testId('host-1'), botId }),
      ),
    ).resolves.toEqual({ kind: 'bundle', bundle: Buffer.from('history'), digest: 'abc' });
    await expect(
      setup(undefined).handler.execute(new FindBotHomeQuery({ hostId: testId('host-1'), botId })),
    ).resolves.toEqual({ kind: 'none' });
  });

  // A host that already has the kept bundle is not sent it again; one that
  // has another (it is where the home came back to) is sent the kept one.
  it('answers "unchanged" only to the digest of the bundle kept', async () => {
    const { bundles, handler } = setup(Buffer.from('history'));

    await expect(
      handler.execute(new FindBotHomeQuery({ hostId: testId('host-1'), botId, known: 'abc' })),
    ).resolves.toEqual({ kind: 'unchanged' });
    expect(bundles.find).not.toHaveBeenCalled();
    await expect(
      handler.execute(new FindBotHomeQuery({ hostId: testId('host-1'), botId, known: 'older' })),
    ).resolves.toMatchObject({ kind: 'bundle' });
  });

  it('refuses a host the bot does not live on as if there were no bot', async () => {
    const { bundles, handler } = setup(Buffer.from('history'));

    await expect(
      handler.execute(new FindBotHomeQuery({ hostId: testId('host-2'), botId })),
    ).rejects.toMatchObject({ code: 'BOTS_001' });
    expect(bundles.find).not.toHaveBeenCalled();
  });
});
