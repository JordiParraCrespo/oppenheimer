// @vitest-environment node
import type { BotEntity, TaskEntity } from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import { botsWorking } from '../dialogs/task/lib/worked-by';

const bohr = { id: 'bot-bohr', name: 'Bohr' } as BotEntity;
const curie = { id: 'bot-curie', name: 'Curie' } as BotEntity;
const bots = new Map([bohr, curie].map((bot) => [bot.id, bot]));

function task(links: [sessionId: string, linkedAt: string][]): Pick<TaskEntity, 'sessions'> {
  return {
    sessions: links.map(([sessionId, linkedAt]) => ({
      sessionId,
      linkedAt: new Date(linkedAt),
      origin: 'linked' as const,
    })),
  } as Pick<TaskEntity, 'sessions'>;
}

describe('botsWorking', () => {
  it('names the bot behind each linked session, newest link first and each bot once', () => {
    const sessions = new Map([
      ['s1', { botId: 'bot-bohr' }],
      ['s2', { botId: 'bot-curie' }],
      ['s3', { botId: 'bot-bohr' }],
    ]);
    const working = botsWorking(
      task([
        ['s1', '2026-11-01T10:00:00Z'],
        ['s2', '2026-11-02T10:00:00Z'],
        ['s3', '2026-11-03T10:00:00Z'],
      ]),
      sessions,
      bots,
    );
    // A bot listed twice, or in link order, would show Bohr under Curie or twice.
    expect(working.map((bot) => bot.name)).toEqual(['Bohr', 'Curie']);
  });

  it('names nobody for a person’s session, a deleted bot or a session not loaded', () => {
    const sessions = new Map([
      ['mine', { botId: null }],
      ['gone', { botId: 'bot-deleted' }],
    ]);
    const working = botsWorking(
      task([
        ['mine', '2026-11-01T10:00:00Z'],
        ['gone', '2026-11-02T10:00:00Z'],
        ['unknown', '2026-11-03T10:00:00Z'],
      ]),
      sessions,
      bots,
    );
    // A row for a person's own session would say a bot works a task it does not.
    expect(working).toEqual([]);
  });
});
