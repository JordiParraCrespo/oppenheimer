// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { answeringLine, groupChatInitials, groupChatMentions } from '../lib/group-chat';

/**
 * What a group chat line names, by id, and how the room says who is
 * answering. What breaks this: an email address or a longer name read as a
 * mention; `@Ada Lovelace` naming a member called Ada too; a name two
 * members share sent as either of them; a case-folded name moving what is
 * read; a member named twice sent twice.
 */
const ada = { id: '00000000-0000-4000-8000-000000000001', name: 'Ada' };
const lovelace = { id: '00000000-0000-4000-8000-000000000002', name: 'Ada Lovelace' };
const curie = { id: '00000000-0000-4000-8000-000000000003', name: 'Curie' };

describe('groupChatMentions', () => {
  it('names each member typed after an @, in the room order, once', () => {
    expect(groupChatMentions('@curie and @Ada, what do you think? @Ada', [ada, curie])).toEqual([
      ada.id,
      curie.id,
    ]);
  });

  it('reads no mention inside an address or a longer word', () => {
    expect(groupChatMentions('write to me@ada.dev, @Adam and @Ada_', [ada])).toEqual([]);
  });

  it('takes the longest name at an @, so a full name does not name its first word', () => {
    expect(groupChatMentions('@Ada Lovelace, over to you', [ada, lovelace])).toEqual([lovelace.id]);
  });

  it('names one of two members who share a name only by the id the menu wrote', () => {
    const twin = { id: '00000000-0000-4000-8000-000000000004', name: 'Ada' };
    expect(groupChatMentions('@Ada what now?', [ada, twin])).toEqual([]);
    expect(groupChatMentions(`@Ada (bot ${twin.id}) what now?`, [ada, twin])).toEqual([twin.id]);
  });

  it('compares a name on the text as written, whatever its case folds to', () => {
    const turkish = { id: '00000000-0000-4000-8000-000000000005', name: 'İnci' };
    expect(groupChatMentions('@İnci @Curie', [turkish, curie])).toEqual([turkish.id, curie.id]);
  });
});

describe('answeringLine', () => {
  it('says nothing when nobody answers, and names one, two, or the first and how many more', () => {
    expect(answeringLine([])).toBeNull();
    expect(answeringLine(['Ada'])).toEqual({ key: 'one', values: { name: 'Ada' } });
    expect(answeringLine(['Ada', 'Curie'])).toEqual({
      key: 'two',
      values: { first: 'Ada', second: 'Curie' },
    });
    expect(answeringLine(['Ada', 'Curie', 'Noether'])).toEqual({
      key: 'many',
      values: { first: 'Ada', count: 2 },
    });
  });
});

describe('groupChatInitials', () => {
  it('takes the first letters of two words, or two of one, without splitting an emoji', () => {
    expect(groupChatInitials('launch planning')).toBe('LP');
    expect(groupChatInitials('Ops')).toBe('OP');
    expect(groupChatInitials('🚀 rocket')).toBe('🚀R');
  });
});
