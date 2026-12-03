import type { BotGroupChatTranscript } from './bot-group-chat.entity';

/**
 * The room once its newest page is read again: the lines the reader already
 * held older than that page stay under it, so a line arriving while they
 * read history never takes the history away. When the page does not reach
 * back to what was held (more lines came than one page holds), what was held
 * is let go and the page stands alone, its `hasOlder` its own, rather than
 * drawn with a gap in the middle.
 */
export function withNewestGroupChatLines(
  held: BotGroupChatTranscript | undefined,
  page: BotGroupChatTranscript,
): BotGroupChatTranscript {
  const first = page.lines[0];
  if (!held || !first || !page.hasOlder) return page;
  const at = held.lines.findIndex((line) => line.id === first.id);
  if (at < 0) return page;
  return {
    lines: [...held.lines.slice(0, at), ...page.lines],
    hasOlder: held.hasOlder,
    workingBotIds: page.workingBotIds,
  };
}

/**
 * The room once a page older than what is held lands above it: each line
 * once, and whether older ones remain after it.
 */
export function withOlderGroupChatLines(
  held: BotGroupChatTranscript,
  page: Pick<BotGroupChatTranscript, 'lines' | 'hasOlder'>,
): BotGroupChatTranscript {
  const shown = new Set(held.lines.map((line) => line.id));
  return {
    lines: [...page.lines.filter((line) => !shown.has(line.id)), ...held.lines],
    hasOlder: page.hasOlder,
    workingBotIds: held.workingBotIds,
  };
}
