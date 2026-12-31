import { BotMemoryFactEntity } from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import {
  lineNote,
  type NoteFor,
} from '../screens/bot-chat/bot-chat-pane/bot-file-editor/bot-memory-editor/lib/line-note';
import type { MemoryRow } from '../screens/bot-chat/bot-chat-pane/lib/memory-draft';

/** What a line says of itself. What breaks this: a fact dated wrongly, or a save whose effect is not said. */
const on: NoteFor = {
  botId: 'bot-1',
  botName: 'Juno',
  now: new Date('2026-12-31T12:00:00').getTime(),
  locale: 'en',
  t: ((key: string, options: object = {}) =>
    [key.split('.').at(-1), ...Object.values(options)].join(' ')) as NoteFor['t'],
  outdated: [],
};
const row = (at: string, change: Partial<MemoryRow> = {}, scope: 'bot' | 'person' = 'bot') => {
  const made = new Date(at);
  const fact = new BotMemoryFactEntity('a', 'Tea', 'bot', 'profile', scope, 'bot-1', made, made);
  return {
    id: 'a',
    content: 'Tea',
    tier: 'profile',
    fact,
    stored: true,
    touched: false,
    ...change,
  } as const;
};
const TODAY = '2026-12-31T08:00:00';

describe('lineNote', () => {
  it('says who wrote it and the day, with its year only when that is another', () => {
    expect(lineNote(row(TODAY), on)).toBe('learnedBy Juno today');
    expect(lineNote(row('2026-10-05T08:00:00'), on)).toBe('learnedBy Juno Oct 5');
    expect(lineNote(row('2025-10-05T08:00:00'), on)).toBe('learnedBy Juno Oct 5, 2025');
    expect(lineNote(row(TODAY, {}, 'person'), on)).toBe('learnedBy Juno today · aboutYou');
  });

  it('says what a save would do to it', () => {
    const typed = { touched: true };
    expect(lineNote(row(TODAY, { ...typed, content: 'Green tea' }), on)).toBe('editedByYou now');
    expect(lineNote(row(TODAY, { ...typed, content: ' ' }), on)).toBe('forgotten');
    const added = { ...typed, fact: null, stored: false };
    expect(lineNote(row(TODAY, added), on)).toBe('addedByYou now');
    expect(lineNote(row(TODAY, { ...typed, content: 'x'.repeat(501) }), on)).toBe('tooLong 1');
  });

  it('says what the bot made of a fact a save was refused for', () => {
    const refused = { ...on, outdated: ['a'] };
    expect(lineNote(row(TODAY, { touched: true, content: 'Mine' }), refused)).toBe('readsNow Tea');
    expect(lineNote(row(TODAY, { touched: true, fact: null }), refused)).toBe('gone');
  });
});
