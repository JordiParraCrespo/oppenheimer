import type { BotEntity } from '@oppenheimer/frontend-consumer';
import { useUpdateBot } from '@oppenheimer/frontend-consumer/react';
import type { BotSection } from '@oppenheimer/shared/schemas/bot';
import { useState } from 'react';
import { withPlacement } from '../lib/placement';

/**
 * Every write to whether `section` lists a bot (the menu's checks, a row's
 * Hide, a bot found elsewhere). `saving` holds the placements in flight, by
 * bot, until each settles; `error` is the last one that failed.
 */
export function usePlaceBot(section: BotSection) {
  const [saving, setSaving] = useState<ReadonlyMap<string, readonly BotSection[]>>(new Map());
  const update = useUpdateBot({
    onSettled: (_saved, _error, { id }) =>
      setSaving((current) => {
        const next = new Map(current);
        next.delete(id);
        return next;
      }),
  });

  return {
    saving,
    place: (bot: BotEntity, shown: boolean) => {
      const sections = withPlacement(bot.sections, section, shown);
      setSaving((current) => new Map(current).set(bot.id, sections));
      update.mutate({ id: bot.id, input: { sections } });
    },
    error: update.error,
    reset: () => update.reset(),
  };
}
