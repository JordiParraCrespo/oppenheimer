import type { BotEntity } from '@oppenheimer/frontend-consumer';
import { useCommandMenu } from '@oppenheimer/frontend-web';
import { mentionedDraft, mentionQuery, mentionRows } from '@/features/bots/lib/mention-menu';

/**
 * A group chat composer's `@` menu: while the draft ends in an `@` being
 * typed, the room's members that match it, and no other bot. The keyboard
 * is the kit's `useCommandMenu`; a pick writes `@<name> `, with the bot's id
 * when another member shares its name (`mentionedDraft`), which is what
 * the send reads the mentions from (`groupChatMentions`).
 */
export function useGroupChatMentionMenu(
  members: readonly BotEntity[],
  draft: string,
  setDraft: (next: string) => void,
) {
  return useCommandMenu<BotEntity, { bots: BotEntity[] }>({
    draft,
    query: mentionQuery(draft),
    rowsFor: (typed) => ({ bots: mentionRows(members, '', typed) }),
    onPick: (bot) => setDraft(mentionedDraft(draft, bot, members)),
  });
}
