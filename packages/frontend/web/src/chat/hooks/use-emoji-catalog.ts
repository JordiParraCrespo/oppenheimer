import { useSubscription } from '@oppenheimer/frontend-core/react';
import { useState } from 'react';
import { type EmojiGroup, loadEmojiCatalog } from '../lib/emoji-catalog';

/**
 * The emoji catalog, grouped; null until its chunk has loaded
 * (`loadEmojiCatalog`, read once and shared by every picker), so a picker
 * opens on its placeholder rather than waiting for the whole grid to draw.
 */
export function useEmojiCatalog(): readonly EmojiGroup[] | null {
  const [groups, setGroups] = useState<readonly EmojiGroup[] | null>(null);
  useSubscription('catalog', () => {
    let current = true;
    void loadEmojiCatalog().then((loaded) => {
      if (current) setGroups(loaded);
    });
    return () => {
      current = false;
    };
  });
  return groups;
}
