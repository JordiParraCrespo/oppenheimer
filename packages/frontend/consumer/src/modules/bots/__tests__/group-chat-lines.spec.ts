import { describe, expect, it } from 'vitest';
import { BotGroupChatLineEntity, type BotGroupChatTranscript } from '../bot-group-chat.entity';
import { withNewestGroupChatLines, withOlderGroupChatLines } from '../group-chat-lines';

/**
 * A room as the reader holds it while lines arrive and they scroll up into
 * its history: the newest page read again keeps the older pages under it,
 * and a page that no longer reaches them stands alone rather than with a gap.
 */
const at = new Date('2026-12-03T10:00:00Z');

function line(id: string): BotGroupChatLineEntity {
  return new BotGroupChatLineEntity(id, 'owner', 'message', null, id, [], at);
}

function room(
  ids: string[],
  hasOlder: boolean,
  workingBotIds: string[] = [],
): BotGroupChatTranscript {
  return { lines: ids.map(line), hasOlder, workingBotIds };
}

const ids = (transcript: BotGroupChatTranscript) => transcript.lines.map((held) => held.id);

describe('withNewestGroupChatLines', () => {
  it('keeps the older pages the reader scrolled into when a new line arrives', () => {
    const held = room(['a', 'b', 'c', 'd'], true);
    const page = room(['c', 'd', 'e'], true, ['bot-1']);

    const next = withNewestGroupChatLines(held, page);

    expect(ids(next)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(next.hasOlder).toBe(true);
    expect(next.workingBotIds).toEqual(['bot-1']);
  });

  it('lets what was held go when the page no longer reaches it, so no gap is drawn', () => {
    const held = room(['a', 'b'], false);
    const page = room(['x', 'y'], true);

    expect(withNewestGroupChatLines(held, page)).toBe(page);
  });

  it('takes a page that holds the whole room as it is', () => {
    const held = room(['a', 'b'], false);
    const page = room(['a', 'b', 'c'], false);

    expect(withNewestGroupChatLines(held, page)).toBe(page);
  });
});

describe('withOlderGroupChatLines', () => {
  it('lays an older page above, each line once', () => {
    const held = room(['c', 'd'], true, ['bot-1']);

    const next = withOlderGroupChatLines(held, room(['a', 'b', 'c'], false));

    expect(ids(next)).toEqual(['a', 'b', 'c', 'd']);
    expect(next.hasOlder).toBe(false);
    expect(next.workingBotIds).toEqual(['bot-1']);
  });
});
