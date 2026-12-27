import { useTimeout } from '@oppenheimer/frontend-core/react';
import { useState } from 'react';

/** How long the card says "Sent" before it gives way to the record in the chat. */
const SENT_FLASH_MS = 1400;

/**
 * The title of a form just sent, held for a moment so the card can say so
 * before it goes; null once the moment has passed.
 */
export function useSentFlash() {
  const [sent, setSent] = useState<string | null>(null);
  useTimeout(sent, SENT_FLASH_MS, () => setSent(null));
  return { sent, flash: setSent };
}
