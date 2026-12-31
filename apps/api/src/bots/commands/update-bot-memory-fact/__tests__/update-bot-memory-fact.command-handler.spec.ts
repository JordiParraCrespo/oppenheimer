import { emptyScope } from '@oppenheimer/backend-authz';
import { None, Some } from 'oxide.ts';
import { testId } from '../../../../__tests__/ids.spec-support';
import { CLOCK, NOW } from '../../../__tests__/bot-clock.spec-support';
import { botMemoryFactRepositoryFake } from '../../../__tests__/bots-ports.spec-support';
import { BotMemoryFactEntity } from '../../../domain/memory/bot-memory-fact.entity';
import { UpdateBotMemoryFactCommand } from '../update-bot-memory-fact.command';
import { UpdateBotMemoryFactCommandHandler } from '../update-bot-memory-fact.command-handler';

const scope = emptyScope(testId('user-1'), testId('org-1'));

const likesCsv = () =>
  BotMemoryFactEntity.createNew({
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    content: 'Likes CSV',
    actor: { kind: 'bot' },
  });

function setup(stored: BotMemoryFactEntity | null, outcome: 'saved' | 'missing' = 'saved') {
  const memory = botMemoryFactRepositoryFake({
    findOneById: async () => (stored ? Some(stored) : None),
    save: async () => outcome,
  });
  const handler = new UpdateBotMemoryFactCommandHandler(memory, CLOCK);
  const reword = (content: string) =>
    handler.execute(
      new UpdateBotMemoryFactCommand({
        scope,
        botId: testId('bot-1'),
        factId: 'fact-1',
        change: { content },
      }),
    );
  return { memory, reword };
}

describe('UpdateBotMemoryFactCommandHandler', () => {
  it('saves the new words as the caller, dated by the clock', async () => {
    const fact = likesCsv();
    const { memory, reword } = setup(fact);
    await expect(reword('Likes TSV')).resolves.toBe(fact.id);
    expect(memory.save).toHaveBeenCalledWith(fact);
    expect(fact).toMatchObject({ content: 'Likes TSV', source: 'user', updatedAt: NOW });
  });

  it('answers the same code for a fact that is not there and one deleted under the write', async () => {
    const code = 'BOTS_008';
    const gone = setup(null);
    await expect(gone.reword('Likes TSV')).rejects.toMatchObject({ code });
    expect(gone.memory.save).not.toHaveBeenCalled();
    await expect(setup(likesCsv(), 'missing').reword('Likes TSV')).rejects.toMatchObject({ code });
  });
});
