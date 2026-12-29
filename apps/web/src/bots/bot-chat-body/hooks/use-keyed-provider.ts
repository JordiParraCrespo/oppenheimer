import { keyedProviderFor } from '@oppenheimer/frontend-consumer';
import { useModelProviders } from '@oppenheimer/frontend-consumer/react';
import { useOncePer } from '@oppenheimer/frontend-core/react';
import type { BotProvider } from '@oppenheimer/shared/schemas/bot';
import { botProvidersOf } from '@oppenheimer/shared/schemas/model-provider';
import { useRef } from 'react';

/**
 * A bot left on a provider with no key, while another provider has one (a
 * bot made before the API picked a keyed provider, or whose key was
 * removed), moves to that provider at its default model, saved through
 * `onMove`. The chat that owns the bot and its save calls it; the model
 * button only draws what it is given.
 */
export function useKeyedProvider(
  provider: BotProvider,
  onMove: (next: { provider: BotProvider; model: null }) => void,
): void {
  const { data: target, isFetchedAfterMount } = useModelProviders({
    refetchOnMount: 'always',
    select: (rows) =>
      keyedProviderFor(
        botProvidersOf(rows.filter((row) => row.configured).map((row) => row.provider)),
        provider,
      ),
  });
  const tried = useRef<string | null>(null);

  // Saves the bot on the server, on keys read since the chat opened (a cached
  // list may predate a key added or removed elsewhere). Each move is asked
  // once, so a refused save that snaps the bot back is said above the box:
  // `tried` remembers it while the bot sits on the provider it moved to, when
  // no move is due and `useOncePer` forgets.
  const step = target && isFetchedAfterMount ? `${provider}>${target}` : null;
  useOncePer(step, () => {
    if (!target || tried.current === step) return;
    tried.current = step;
    onMove({ provider: target, model: null });
  });
}
