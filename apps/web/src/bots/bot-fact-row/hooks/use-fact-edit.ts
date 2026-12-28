import type { BotMemoryFactEntity } from '@oppenheimer/frontend-consumer';
import { useUpdateBotFact } from '@oppenheimer/frontend-consumer/react';
import type { BotMemoryScope, BotMemoryTier } from '@oppenheimer/shared/schemas/bot';
import { useState } from 'react';

/**
 * Changing a fact: its words, reworded in place through `draft` (null while
 * nobody edits it), and where it is kept. Both are one write, so either in
 * flight holds the other. A save that lands closes the edit, one that fails
 * keeps the draft, and one that changes nothing writes nothing.
 */
export function useFactEdit(botId: string, fact: BotMemoryFactEntity) {
  const [draft, setDraft] = useState<string | null>(null);
  const update = useUpdateBotFact({ onSuccess: () => setDraft(null) });

  return {
    draft,
    setDraft,
    start: () => setDraft(fact.content),
    save: () => {
      const content = draft?.trim();
      if (!content) return;
      if (content === fact.content) setDraft(null);
      else update.mutate({ id: botId, factId: fact.id, content });
    },
    /** Escape: the draft goes, and a failure stays on the row. */
    close: () => setDraft(null),
    /** Cancel: the draft goes with the failure it left. */
    cancel: () => {
      setDraft(null);
      update.reset();
    },
    keep: (change: { tier?: BotMemoryTier; scope?: BotMemoryScope }) =>
      update.mutate({ id: botId, factId: fact.id, ...change }),
    pending: update.isPending,
    error: update.error,
    dismissError: () => update.reset(),
  };
}
