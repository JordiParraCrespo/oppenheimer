import { randomUUID } from 'node:crypto';
import type { SaveBotMemoryDto } from '@oppenheimer/shared';
import { userActor } from '../domain/bot.types';
import { BotMemoryFactEntity } from '../domain/memory/bot-memory-fact.entity';
import { factsNamedBy, memoryWritesOf } from '../domain/memory/memory-save.policy';

/**
 * What a save of the memory's document does to the facts as they are now, and
 * which of them stand in its way. The lock and the cap are the integration
 * spec's.
 */
const READ_AT = new Date('2026-12-30T10:00:00.123Z');
const SINCE = new Date('2026-12-30T10:00:01.000Z');
const by = { organizationId: randomUUID(), botId: randomUUID(), actor: userActor(randomUUID()) };

function kept(content: string, change: { tier?: 'profile' | 'log'; updatedAt?: Date } = {}) {
  return BotMemoryFactEntity.create({
    id: randomUUID(),
    createdAt: READ_AT,
    updatedAt: change.updatedAt ?? READ_AT,
    props: {
      organizationId: by.organizationId,
      botId: by.botId,
      content,
      source: 'bot',
      tier: change.tier ?? 'profile',
      scope: 'bot',
    },
  });
}

const save = (lines: Partial<SaveBotMemoryDto>): SaveBotMemoryDto => ({
  changed: [],
  added: [],
  removed: [],
  ...lines,
});
const seenAt = READ_AT.toISOString();

describe('memoryWritesOf', () => {
  it('writes the lines the person changed, added and removed', () => {
    const [reworded, forgotten] = [
      kept('Releases go out on Thursdays.'),
      kept('Staging is devbox.'),
    ];
    const added = randomUUID();
    const edit = save({
      changed: [{ id: reworded.id, content: 'Releases go out on Fridays.', tier: 'log', seenAt }],
      added: [{ id: added, content: 'Always squash merge.', tier: 'profile' }],
      removed: [{ id: forgotten.id, seenAt }],
    });
    expect(factsNamedBy(edit)).toEqual([reworded.id, added, forgotten.id]);
    expect(memoryWritesOf(edit, [reworded, forgotten], by)).toMatchObject({
      edited: [
        { id: reworded.id, content: 'Releases go out on Fridays.', tier: 'log', source: 'user' },
      ],
      added: [
        {
          id: added,
          content: 'Always squash merge.',
          tier: 'profile',
          source: 'user',
          scope: 'bot',
        },
      ],
      removed: [forgotten.id],
    });
  });

  // What breaks this: moving a line to the other part recorded as the person's words.
  it('leaves a fact that only moved to the other part as whose it was', () => {
    const fact = kept('Staging is devbox.');
    const writes = memoryWritesOf(
      save({ changed: [{ id: fact.id, content: fact.content, tier: 'log', seenAt }] }),
      [fact],
      by,
    );
    expect(writes).toMatchObject({ edited: [{ tier: 'log', source: 'bot' }] });
  });

  // What breaks this: a sentence the bot corrected while the person typed
  // over the old one, written over without a word.
  it('names every fact that changed or went since it was read, and writes none', () => {
    const [changed, removed, untouched] = [
      kept('Now on Fridays.', { updatedAt: SINCE }),
      kept('Now on devbox.', { updatedAt: SINCE }),
      kept('Always squash merge.'),
    ];
    const gone = randomUUID();
    expect(
      memoryWritesOf(
        save({
          changed: [
            { id: changed.id, content: 'On Mondays.', tier: 'profile', seenAt },
            { id: gone, content: 'Reviews in Spanish.', tier: 'profile', seenAt },
            { id: untouched.id, content: 'Never squash.', tier: 'profile', seenAt },
          ],
          removed: [{ id: removed.id, seenAt }],
        }),
        [changed, removed, untouched],
        by,
      ),
    ).toEqual({ conflicts: [changed.id, gone, removed.id] });
  });

  // What breaks this: a save whose answer was lost, sent again: refused as a
  // conflict with itself, or its new facts added twice.
  it('finds nothing to do when the same save comes again', () => {
    const first = kept('Releases go out on Fridays.', { tier: 'log', updatedAt: SINCE });
    const added = kept('Always squash merge.', { updatedAt: SINCE });
    expect(
      memoryWritesOf(
        save({
          changed: [{ id: first.id, content: first.content, tier: 'log', seenAt }],
          added: [{ id: added.id, content: added.content, tier: 'profile' }],
          removed: [{ id: randomUUID(), seenAt }],
        }),
        [first, added],
        by,
      ),
    ).toEqual({ added: [], edited: [], removed: [] });
  });

  it('rewrites a line it added before, when the person typed on since', () => {
    const added = kept('Always squash', { updatedAt: SINCE });
    expect(
      memoryWritesOf(
        save({ added: [{ id: added.id, content: 'Always squash merge.', tier: 'profile' }] }),
        [added],
        by,
      ),
    ).toMatchObject({ added: [], edited: [{ id: added.id, content: 'Always squash merge.' }] });
  });
});
