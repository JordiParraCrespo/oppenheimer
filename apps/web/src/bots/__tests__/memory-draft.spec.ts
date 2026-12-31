import { BotMemoryFactEntity } from '@oppenheimer/frontend-consumer';
import type { BotMemoryTier } from '@oppenheimer/shared/schemas/bot';
import { describe, expect, it } from 'vitest';
import {
  addedLine,
  draftAfterSave,
  isUnsaved,
  keptMemoryDraft,
  type MemoryDraft,
  memoryRows,
  memorySave,
  movedLine,
  NO_DRAFT,
  outdatedLines,
  pastedFacts,
  readMemoryDraft,
  readsAnew,
  rebasedDraft,
  removedAsLines,
  removedLine,
  savesNothing,
  typedLine,
  withoutLines,
} from '../screens/bot-chat/bot-chat-pane/lib/memory-draft';

/**
 * What the person did to the memory, over facts the bot goes on changing. What
 * breaks this: a line that jumps, a fact written over one the person never
 * read, or a change that is lost when the facts are read again.
 */

const DAY = '2026-12-30T09:00:00.000Z';
const LATER = '2026-12-31T09:00:00.000Z';
const fact = (id: string, content: string, tier: BotMemoryTier = 'profile', at = DAY) =>
  new BotMemoryFactEntity(id, content, 'user', tier, 'bot', 'bot-1', new Date(DAY), new Date(at));
const facts = [fact('a', 'One'), fact('b', 'Two'), fact('c', 'Three', 'log')];
const over = (draft: MemoryDraft) => ({ facts, draft });
const texts = (draft: MemoryDraft, read = facts) => {
  const { profile, log } = memoryRows(read, draft);
  return [profile.map((row) => row.content), log.map((row) => row.content)];
};

describe('the memory as a document', () => {
  it('sends the lines that differ, and nothing for one typed back as it was', () => {
    const typed = typedLine(over(NO_DRAFT), 'a', 'One more');
    expect(memorySave(typed, facts)).toEqual({
      changed: [{ id: 'a', content: 'One more', tier: 'profile', seenAt: DAY }],
      added: [],
      removed: [],
    });
    expect(typedLine(over(typed), 'a', 'One')).toEqual(NO_DRAFT);
    expect(savesNothing(memorySave(typedLine(over(NO_DRAFT), 'a', 'One '), facts))).toBe(true);
  });

  it('puts a new line under the one it was made from, and forgets a line taken out', () => {
    const added = addedLine(over(NO_DRAFT), 'n', { content: 'New', tier: 'profile' }, 'a');
    expect(texts(added)).toEqual([['One', 'New', 'Two'], ['Three']]);
    const gone = removedLine(over(added), 'a', null);
    expect(texts(gone)).toEqual([['New', 'Two'], ['Three']]);
    expect(memorySave(gone, facts)).toEqual({
      changed: [],
      added: [{ id: 'n', content: 'New', tier: 'profile', after: null }],
      removed: [{ id: 'a', seenAt: DAY }],
    });
  });

  it('forgets a fact whose line was emptied, and sends no blank one', () => {
    const emptied = typedLine(over(NO_DRAFT), 'b', '  ');
    const blank = addedLine(over(emptied), 'n', { content: '', tier: 'log' }, null);
    expect(memorySave(blank, facts)).toEqual({
      changed: [],
      added: [],
      removed: [{ id: 'b', seenAt: DAY }],
    });
  });

  // What breaks this: a line that is somewhere else once the file is opened
  // again, or one that was only reworded sent somewhere.
  it('says what each new or moved line stands under, of the lines that stay', () => {
    const line = { content: 'New', tier: 'profile' } as const;
    const first = addedLine(over(NO_DRAFT), 'n', line, 'a');
    const second = addedLine(over(first), 'm', line, 'n');
    const blank = addedLine(over(second), 'o', { ...line, content: ' ' }, 'm');
    const last = addedLine(over(blank), 'p', line, 'o');
    const reworded = typedLine(over(last), 'b', 'Two more');
    const save = memorySave(movedLine(over(reworded), 'a', 'log', 'c'), facts);
    expect(save.added.map(({ id, after }) => [id, after])).toEqual([
      ['n', null],
      ['m', 'n'],
      ['p', 'm'],
    ]);
    expect(save.changed.map(({ id, after }) => [id, after])).toEqual([
      ['b', undefined],
      ['a', 'c'],
    ]);
  });

  // What breaks this: a line shown where no save would leave it.
  it('puts a line back in its place when it comes back to its part, and what stood under it stays', () => {
    const line = { content: 'New', tier: 'profile' } as const;
    const under = addedLine(over(NO_DRAFT), 'n', line, 'b');
    const away = movedLine(over(under), 'b', 'log', null);
    expect(texts(away)).toEqual([
      ['One', 'New'],
      ['Two', 'Three'],
    ]);
    expect(memorySave(away, facts).added[0]?.after).toBe('a');
    const back = movedLine(over(away), 'b', 'profile', 'n');
    expect(texts(back)[0]).toEqual(['One', 'New', 'Two']);
    expect(memorySave(back, facts).changed).toEqual([]);
  });

  // What breaks this: a line put over what the bot learned since, though it was only typed on.
  it('sends no place again once a save has stored it, but for a line moved since', () => {
    const draft = addedLine(over(NO_DRAFT), 'n', { content: 'New', tier: 'profile' }, null);
    const sent = memorySave(draft, facts);
    const saved = [fact('n', 'New', 'profile', LATER)];
    const now = [fact('d', 'Learned'), ...saved, ...facts];
    const typed = draftAfterSave(typedLine(over(draft), 'n', 'New and more'), facts, saved, sent);
    expect(texts(typed, now)[0].slice(0, 2)).toEqual(['Learned', 'New and more']);
    expect(memorySave(typed, now).changed[0]).not.toHaveProperty('after');
    const moved = draftAfterSave(movedLine(over(draft), 'n', 'log', 'c'), facts, saved, sent);
    expect(memorySave(moved, now).changed[0]).toMatchObject({ tier: 'log', after: 'c' });
  });

  // What breaks this: a line that jumps when the answer of a save comes, away from where it was put back meanwhile.
  it('keeps where a line was put back while the save that moved it was on its way', () => {
    const away = movedLine(over(NO_DRAFT), 'b', 'log', null);
    const sent = memorySave(away, facts);
    const saved = [fact('b', 'Two', 'log', LATER)];
    const back = draftAfterSave(movedLine(over(away), 'b', 'profile', 'a'), facts, saved, sent);
    const now = [...saved, ...facts.filter(({ id }) => id !== 'b')];
    expect(texts(back, now)).toEqual([['One', 'Two'], ['Three']]);
    expect(memorySave(back, now).changed).toEqual([
      { id: 'b', content: 'Two', tier: 'profile', seenAt: LATER, after: 'a' },
    ]);

    // And a line typed under it before the answer.
    const typed = addedLine(
      over(movedLine(over(away), 'b', 'profile', 'a')),
      'n',
      { content: 'New', tier: 'profile' },
      'b',
    );
    const both = draftAfterSave(typed, facts, saved, sent);
    expect(texts(both, now)).toEqual([['One', 'Two', 'New'], ['Three']]);
    expect(memorySave(both, now).added[0]?.after).toBe('b');
  });

  // What breaks this: a line moved out and back during a save that jumps to where
  // it was sent, with nothing left to save; or one that is unsaved for ever.
  it('keeps a line that is elsewhere in the part it was sent in, for the next save to store', () => {
    const draft = addedLine(over(NO_DRAFT), 'n', { content: 'New', tier: 'profile' }, 'a');
    const sent = memorySave(draft, facts);
    const saved = [fact('n', 'New', 'profile', LATER)];
    const now = [facts[0], ...saved, ...facts.slice(1)] as BotMemoryFactEntity[];
    const away = movedLine(over(draft), 'n', 'log', null);
    const left = draftAfterSave(movedLine(over(away), 'n', 'profile', 'b'), facts, saved, sent);
    expect(texts(left, now)[0]).toEqual(['One', 'Two', 'New']);
    expect(readMemoryDraft(keptMemoryDraft(left))).toEqual(left);
    const second = memorySave(left, now);
    expect(second.changed).toEqual([
      { id: 'n', content: 'New', tier: 'profile', seenAt: LATER, after: 'b' },
    ]);
    const stored = [facts[0], facts[1], ...saved, facts[2]] as BotMemoryFactEntity[];
    expect(isUnsaved(draftAfterSave(left, now, saved, second), stored)).toBe(false);
  });

  it('leaves a line typed while a save was on its way where it was typed', () => {
    const typed = typedLine(over(NO_DRAFT), 'c', 'Three!');
    const sent = memorySave(typed, facts);
    const draft = addedLine(over(typed), 'n', { content: 'New', tier: 'profile' }, 'a');
    const saved = [fact('c', 'Three!', 'log', LATER)];
    const now = [...facts.slice(0, 2), ...saved];
    expect(texts(draftAfterSave(draft, facts, saved, sent), now)[0]).toEqual(['One', 'New', 'Two']);
  });

  it('gives up where a line was moved to along with the line', () => {
    const draft = movedLine(over(NO_DRAFT), 'a', 'log', 'c');
    expect(isUnsaved(withoutLines(draft, ['a']), facts)).toBe(false);
  });

  it('has nothing left to save once a line under an empty one is stored', () => {
    const blank = addedLine(over(NO_DRAFT), 'e', { content: '', tier: 'profile' }, 'a');
    const draft = addedLine(over(blank), 'n', { content: 'New', tier: 'profile' }, 'e');
    const saved = [fact('n', 'New', 'profile', LATER)];
    const left = draftAfterSave(draft, facts, saved, memorySave(draft, facts));
    const now = [facts[0], ...saved, ...facts.slice(1)] as BotMemoryFactEntity[];
    expect(isUnsaved(left, now)).toBe(false);
  });

  it('moves a line to the other part, and there only once', () => {
    const moved = movedLine(over(NO_DRAFT), 'a', 'log', null);
    expect(texts(moved)).toEqual([['Two'], ['One', 'Three']]);
    expect(movedLine(over(moved), 'a', 'log', null)).toBe(moved);
  });

  it('shows what the bot learns meanwhile among the lines, and keeps those of the person', () => {
    const typed = typedLine(over(NO_DRAFT), 'a', 'One more');
    expect(texts(typed, [fact('d', 'Learned'), ...facts])[0]).toEqual([
      'Learned',
      'One more',
      'Two',
    ]);
    const forgotten = facts.filter(({ id }) => id !== 'a');
    expect(texts(typed, forgotten)[0]).toEqual(['Two', 'One more']);
  });

  // What breaks this: a line about something the bot forgot, or tidied into
  // another fact, added again without a word.
  it('asks before it adds a line whose fact is gone, and drops one that says nothing', () => {
    const typed = typedLine(over(typedLine(over(NO_DRAFT), 'a', 'One more')), 'b', '');
    const now = [fact('c', 'Three', 'log')];
    expect(memorySave(typed, now)).toEqual({
      changed: [{ id: 'a', content: 'One more', tier: 'profile', seenAt: DAY }],
      added: [],
      removed: [{ id: 'b', seenAt: DAY }],
    });
    expect(outdatedLines(typed, now)).toEqual(['a', 'b']);
    expect(memorySave(rebasedDraft(typed, now, now, ['a', 'b']), now)).toEqual({
      changed: [],
      added: [{ id: 'a', content: 'One more', tier: 'profile', after: null }],
      removed: [],
    });
  });

  it('keeps when a fact was read, however often it is typed over since', () => {
    const typed = typedLine(over(NO_DRAFT), 'a', 'Mine');
    const now = [fact('a', 'The bot’s', 'profile', LATER), ...facts.slice(1)];
    const again = typedLine({ facts: now, draft: typed }, 'a', 'Mine again');
    expect(memorySave(again, now).changed[0]?.seenAt).toBe(DAY);
    const gone = removedLine({ facts: now, draft: again }, 'a', null);
    expect(memorySave(gone, now).removed).toEqual([{ id: 'a', seenAt: DAY }]);
    expect(outdatedLines(gone, now)).toEqual(['a']);
  });

  it('keeps the bot’s newer words in a line that was only moved', () => {
    const moved = movedLine(over(NO_DRAFT), 'a', 'log', null);
    const now = [fact('a', 'The bot’s', 'profile', LATER), ...facts.slice(1)];
    expect(texts(moved, now)[1]).toEqual(['The bot’s', 'Three']);
  });

  // What breaks this: a line whose save landed with no answer, and was corrected
  // elsewhere since, saved over that correction.
  it('knows a line it added only as it was made', () => {
    const added = addedLine(over(NO_DRAFT), 'n', { content: 'Mine', tier: 'log' }, null);
    const now = [fact('n', 'Corrected', 'log', LATER), ...facts];
    const again = typedLine({ facts: now, draft: added }, 'n', 'Mine still');
    for (const draft of [added, again]) {
      expect(memorySave(draft, now).changed[0]?.seenAt).toBe(DAY);
      expect(outdatedLines(draft, now)).toEqual(['n']);
    }
  });

  it('brings back only the lines taken out whose facts say something else now', () => {
    const draft = ['a', 'b', 'c'].reduce((left, id) => removedLine(over(left), id, null), NO_DRAFT);
    const now = [fact('b', 'Two'), fact('c', 'Newer', 'log', LATER)];
    const back = removedAsLines(draft, now);
    expect(back.removed).toEqual({ a: DAY, b: DAY });
    expect(back.changed).toEqual({ c: { content: '', tier: 'log', seenAt: DAY } });
    expect(readMemoryDraft(keptMemoryDraft(back))).toEqual(back);
  });

  it('knows when any of the facts says what was not shown, or is gone', () => {
    const now = [fact('a', 'One'), fact('b', 'Newer', 'profile', LATER)];
    expect(readsAnew(['a', 'b'], facts, now)).toBe(true);
    expect(readsAnew(['a', 'c'], facts, now)).toBe(true);
    expect(readsAnew(['a'], facts, now)).toBe(false);
    // Gone when it was shown, and gone still.
    expect(readsAnew(['c'], now, now)).toBe(false);
    // Gone when it was shown, and there again, as a tidy-up taken back leaves it.
    expect(readsAnew(['c'], now, facts)).toBe(true);
  });

  // What breaks this: a fact somebody moved meanwhile, moved back by a save of its words.
  it('sends the part a fact is in now with new words, but where the person moved it', () => {
    const typed = typedLine(over(NO_DRAFT), 'a', 'Mine');
    const now = [fact('a', 'One', 'log', LATER), ...facts.slice(1)];
    expect(memorySave(typed, now).changed[0]?.tier).toBe('log');
    const moved = typedLine(over(movedLine(over(NO_DRAFT), 'c', 'profile', null)), 'c', 'Mine');
    expect(memorySave(moved, facts).changed[0]?.tier).toBe('profile');
    expect(memorySave(typedLine(over(moved), 'c', 'Three'), facts).changed[0]).toMatchObject({
      content: 'Three',
      tier: 'profile',
    });
  });

  it('keeps where the person moved a line while its fact is gone', () => {
    const moved = movedLine(over(NO_DRAFT), 'c', 'profile', null);
    const worded = typedLine(over(moved), 'c', 'Mine');
    const typed = typedLine({ facts: facts.slice(0, 2), draft: worded }, 'c', 'Mine still');
    expect(memorySave(typed, facts).changed[0]?.tier).toBe('profile');
  });

  it('has no line for a fact that is gone when only its part was changed, or it was taken out', () => {
    const now = facts.slice(1);
    const moved = movedLine(over(NO_DRAFT), 'a', 'log', null);
    expect(texts(moved, now)).toEqual([['Two'], ['Three']]);
    const typed = typedLine(over(NO_DRAFT), 'a', 'Mine');
    expect(memoryRows(now, typed).profile.at(-1)).toMatchObject({ fact: null, stored: true });
    expect(removedLine({ facts: now, draft: typed }, 'a', null).removed).toEqual({});
  });

  it('moves a line whose words were changed, and no other', () => {
    const more = [...facts, fact('d', 'Four', 'log')];
    const typed = typedLine({ facts: more, draft: NO_DRAFT }, 'a', 'Mine');
    const moved = movedLine({ facts: more, draft: typed }, 'a', 'log', 'c');
    expect(texts(moved, more)).toEqual([['Two'], ['Three', 'Mine', 'Four']]);
    const added = addedLine(
      { facts: more, draft: NO_DRAFT },
      'n',
      { content: 'New', tier: 'profile' },
      'a',
    );
    expect(texts(added, more)[1]).toEqual(['Three', 'Four']);
  });

  it('adds new lines in the order they are read in', () => {
    const first = addedLine(over(NO_DRAFT), 'n', { content: 'Second', tier: 'profile' }, null);
    const both = addedLine(over(first), 'm', { content: 'First', tier: 'profile' }, null);
    expect(memorySave(both, facts).added.map(({ id }) => id)).toEqual(['m', 'n']);
  });

  it('calls nothing unsaved that a save would not send', () => {
    expect(isUnsaved(typedLine(over(NO_DRAFT), 'a', 'One '), facts)).toBe(false);
    const blank = addedLine(over(NO_DRAFT), 'n', { content: ' ', tier: 'log' }, null);
    expect(isUnsaved(blank, facts)).toBe(false);
    expect(isUnsaved(typedLine(over(blank), 'n', 'New'), facts)).toBe(true);
  });

  it('knows the lines the bot wrote since, and rebases or gives up those alone', () => {
    const typed = typedLine(over(typedLine(over(NO_DRAFT), 'a', 'Mine')), 'b', 'Mine too');
    const now = [fact('a', 'The bot’s', 'profile', LATER), ...facts.slice(1)];
    expect(outdatedLines(typed, facts)).toEqual([]);
    expect(outdatedLines(typed, now)).toEqual(['a']);
    const mine = memorySave(rebasedDraft(typed, now, now, ['a']), now);
    expect(mine.changed.map(({ id, seenAt }) => [id, seenAt]).sort()).toEqual([
      ['a', LATER],
      ['b', DAY],
    ]);
    expect(texts(withoutLines(typed, ['a']), now)[0]).toEqual(['The bot’s', 'Mine too']);
  });

  it('keeps what was typed while a save was on its way', () => {
    const sent = addedLine(over(NO_DRAFT), 'n', { content: 'New', tier: 'profile' }, null);
    const typed = typedLine(over(sent), 'n', 'New and more');
    const saved = [fact('n', 'New', 'profile', LATER), ...facts];
    const answered = draftAfterSave(sent, facts, saved, memorySave(sent, facts));
    expect(savesNothing(memorySave(answered, saved))).toBe(true);
    const spaced = typedLine(over(sent), 'n', 'New ');
    expect(rebasedDraft(spaced, facts, saved, ['n']).changed).toEqual({});
    expect(rebasedDraft(spaced, facts, saved, ['n'], 'n').changed.n?.content).toBe('New ');
    expect(memorySave(rebasedDraft(typed, facts, saved, ['n']), saved).changed).toEqual([
      { id: 'n', content: 'New and more', tier: 'profile', seenAt: LATER, after: null },
    ]);
  });

  it('never saves over words written right after a save, which its answer has already', () => {
    const typed = typedLine(over(NO_DRAFT), 'a', 'Mine');
    const sent = memorySave(typed, facts);
    const saved = [fact('a', 'Theirs', 'profile', LATER)];
    const now = [...saved, ...facts.slice(1)];
    expect(isUnsaved(draftAfterSave(typed, facts, saved, sent), now)).toBe(false);
    expect(isUnsaved(draftAfterSave(typed, facts, [], sent), facts.slice(1))).toBe(false);
    const moved = [fact('a', 'Mine', 'log', LATER)];
    expect(isUnsaved(draftAfterSave(typed, facts, moved, sent), moved)).toBe(false);
    const further = draftAfterSave(
      typedLine(over(typed), 'a', 'Mine, and more'),
      facts,
      saved,
      sent,
    );
    expect(memorySave(further, now).changed[0]).toMatchObject({
      content: 'Mine, and more',
      seenAt: DAY,
    });
    expect(outdatedLines(further, now)).toEqual(['a']);
  });

  it('goes on from what a save wrote, for the lines typed in meanwhile', () => {
    const typed = removedLine(over(typedLine(over(NO_DRAFT), 'a', 'Mine')), 'b', null);
    const sent = memorySave(typed, facts);
    const saved = [fact('a', 'Mine', 'profile', LATER)];
    const now = [...saved, ...facts.slice(2)];
    expect(isUnsaved(draftAfterSave(typed, facts, saved, sent), now)).toBe(false);
    const further = draftAfterSave(
      typedLine(over(typed), 'a', 'Mine, and more'),
      facts,
      saved,
      sent,
    );
    expect(outdatedLines(further, now)).toEqual([]);
    expect(memorySave(further, now).changed[0]?.seenAt).toBe(LATER);
  });

  it('is kept as text, empty when nothing is, and is not trusted when read', () => {
    const typed = typedLine(over(NO_DRAFT), 'a', 'One more');
    expect(readMemoryDraft(keptMemoryDraft(typed))).toEqual(typed);
    expect(keptMemoryDraft(NO_DRAFT)).toBe('');
    expect(readMemoryDraft('{"changed":')).toBe(NO_DRAFT);
    expect(readMemoryDraft('{"changed":[]}')).toBe(NO_DRAFT);
  });

  it('reads pasted text as a fact a line, without the signs of a list', () => {
    expect(pastedFacts('- One\r\n\n2. Two\n  • Three\n-not a sign')).toEqual([
      'One',
      'Two',
      'Three',
      '-not a sign',
    ]);
  });
});
