import type { Provider } from '@nestjs/common';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import { testId } from '../../__tests__/ids.spec-support';
import { entityManagerFake } from '../../__tests__/store-fakes.spec-support';
import { BotMemoryClearRegistry } from '../../bots/application/bot-memory-clear.registry';
import { BotsChatModule } from '../bots-chat.module';
import { BotMemoryDreamClearRepository } from '../database/bot-memory-dream-clear.repository';

const providers: Provider[] = Reflect.getMetadata(MODULE_METADATA.PROVIDERS, BotsChatModule);

const takes = (provider: Provider, dependency: unknown) =>
  typeof provider === 'object' &&
  'inject' in provider &&
  Boolean(provider.inject?.some((each) => each === dependency));

describe('BotsChatModule', () => {
  // What breaks this: the module no longer contributing its clear. The clear
  // still works, and undoing the last dream brings the cleared facts back.
  it('drops a bot’s last dream with its memory, in the clear’s own transaction', async () => {
    const app = await Test.createTestingModule({
      providers: [
        BotMemoryClearRegistry,
        ...providers.filter(
          (provider) =>
            provider === BotMemoryDreamClearRepository ||
            takes(provider, BotMemoryDreamClearRepository),
        ),
      ],
    }).compile();
    const manager = entityManagerFake({ query: vi.fn(async () => [[], 1]) });

    await app
      .get(BotMemoryClearRegistry)
      .clearWithin(manager, { organizationId: testId('org-1'), botId: testId('bot-1') });

    expect(manager.query).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('DELETE FROM bot_memory_dream'),
      ['org-1', 'bot-1'],
    );
  });
});
