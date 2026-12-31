import type { BotId, OrganizationId } from '@oppenheimer/shared';
import { testId } from '../../__tests__/ids.spec-support';
import { entityManagerFake } from '../../__tests__/store-fakes.spec-support';
import { BotMemoryClearRegistry } from '../application/bot-memory-clear.registry';
import { botMemoryClearRepositoryFake } from './bots-ports.spec-support';

/**
 * What a bot's memory takes with it when it is cleared. What breaks this: an
 * application wired without its contributor clearing the facts and saying it is
 * done, while the last dream stays and its undo brings them back.
 */
describe('BotMemoryClearRegistry', () => {
  const bot = { organizationId: testId<OrganizationId>('org-1'), botId: testId<BotId>('bot-1') };

  it('runs every contribution once, in order, in the clear’s own transaction', async () => {
    const ran: string[] = [];
    const [first, second] = ['first', 'second'].map((name) =>
      botMemoryClearRepositoryFake({
        clearWithin: async () => {
          ran.push(name);
        },
      }),
    );
    const registry = new BotMemoryClearRegistry();
    registry.registerAll([first, second]);
    registry.registerAll([first]);
    const manager = entityManagerFake({});

    await registry.clearWithin(manager, bot);

    expect(ran).toEqual(['first', 'second']);
    expect(first.clearWithin).toHaveBeenCalledExactlyOnceWith(manager, bot);
  });

  it('refuses to clear when nothing was contributed', async () => {
    await expect(
      new BotMemoryClearRegistry().clearWithin(entityManagerFake({}), bot),
    ).rejects.toThrow(/Nothing was contributed/);
  });
});
