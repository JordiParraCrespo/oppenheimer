import { useDebouncedValue } from '@oppenheimer/design-system-web';
import type { BotEntity } from '@oppenheimer/frontend-consumer';
import { useBotOptions } from '@oppenheimer/frontend-consumer/react';
import { CORE_CONFIG } from '@oppenheimer/frontend-core/config';
import { useCommandMenu } from '@oppenheimer/frontend-web';
import { mentionedDraft, mentionQuery, mentionRows } from '@/features/bots/lib/mention-menu';

/**
 * The composer's `@` menu: while the draft ends in an `@` being typed, the
 * workspace's other bots whose name holds it, asked of the API once typing
 * settles and only while one is (the answer on screen stays meanwhile). The keyboard
 * is the kit's `useCommandMenu`; a pick writes `@<name> `, with the bot's id
 * when another shares its name, or the page cannot rule one out (`mentionedDraft`).
 */
export function useMentionMenu(botId: string, draft: string, setDraft: (next: string) => void) {
  const query = mentionQuery(draft);
  // The menu opens on the `@` at once, on the first bots; the name typed after it is asked once settled.
  const settled = useDebouncedValue(query ?? '', CORE_CONFIG.input.searchDebounceMs);
  const { data: page } = useBotOptions(query === null ? '' : settled, { enabled: query !== null });
  const bots = page?.items;
  // The page holds every match, so a namesake of a pick would be on it.
  const complete = page !== undefined && page.items.length >= page.total;
  return useCommandMenu<BotEntity, { bots: BotEntity[] }>({
    draft,
    query,
    rowsFor: (typed) => ({ bots: mentionRows(bots ?? [], botId, typed) }),
    onPick: (bot) => setDraft(mentionedDraft(draft, bot, bots ?? [], complete)),
  });
}
