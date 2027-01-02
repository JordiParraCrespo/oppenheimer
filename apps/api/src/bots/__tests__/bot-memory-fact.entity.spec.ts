import { testId } from '../../__tests__/ids.spec-support';
import { userActor } from '../domain/bot.types';
import { BotMemoryFactEntity } from '../domain/memory/bot-memory-fact.entity';
import { NOW } from './bot-clock.spec-support';

/**
 * A remembered fact's edits. What breaks this: moving a fact between tiers
 * taking its authorship, or an edit writing columns it did not change over an
 * edit made since.
 */
function fact(): BotMemoryFactEntity {
  return BotMemoryFactEntity.createNew({
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    content: 'Likes CSV',
    actor: { kind: 'bot' },
  });
}

describe('BotMemoryFactEntity', () => {
  it('takes new words as whoever wrote them, dated when they did', () => {
    const edited = fact();
    edited.edit({ content: ' Likes TSV ' }, userActor(testId('user-1')), NOW);
    expect(edited).toMatchObject({ content: 'Likes TSV', source: 'user', updatedAt: NOW });
    expect([...edited.editedFields].sort()).toEqual(['content', 'source']);
  });

  it('moves between tiers and scopes without changing who wrote it', () => {
    const moved = fact();
    moved.edit({ tier: 'log', scope: 'person' }, userActor(testId('user-1')), NOW);
    expect(moved).toMatchObject({ tier: 'log', scope: 'person', source: 'bot' });
    expect([...moved.editedFields].sort()).toEqual(['scope', 'tier']);
  });
});
