import type { BotEntity } from '@oppenheimer/frontend-consumer';
import { useBots } from '@oppenheimer/frontend-consumer/react';
import { useCommandMenu } from '@oppenheimer/frontend-web';
import { mentionedDraft, mentionQuery, mentionRows } from '@/features/bots/lib/mention-menu';

/**
 * The composer's `@` menu: while the draft ends in an `@` being typed, the
 * workspace's other bots that match it, read only while one is. The keyboard
 * is the kit's `useCommandMenu`; a pick writes `@<name> `, with the bot's id
 * when another shares its name (`mentionedDraft`).
 */
export function useMentionMenu(botId: string, draft: string, setDraft: (next: string) => void) {
  const query = mentionQuery(draft);
  const { data: bots } = useBots({ enabled: query !== null });
  return useCommandMenu<BotEntity, { bots: BotEntity[] }>({
    draft,
    query,
    rowsFor: (typed) => ({ bots: mentionRows(bots ?? [], botId, typed) }),
    onPick: (bot) => setDraft(mentionedDraft(draft, bot, bots ?? [])),
  });
}
