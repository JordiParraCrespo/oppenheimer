import { useTimeout } from '@oppenheimer/frontend-core/react';
import { useState } from 'react';

/** How long a person may go on typing a note after its card has gone. */
const STILL_TYPING_MS = 5_000;

/**
 * Whether the card a refusal was being written on has just gone, decided in
 * another tab or dismissed by a message: the words still being typed are not
 * the next card's keys. It passes by itself, since the next card may come much
 * later. `approvalId` is the card that waits now, null while none does.
 */
export function useInterruptedNote(approvalId: string | null): {
  interrupted: boolean;
  onNoting: (noting: boolean) => void;
} {
  const [notedId, setNotedId] = useState<string | null>(null);
  const interrupted = notedId !== null && notedId !== approvalId;
  useTimeout(interrupted ? notedId : null, STILL_TYPING_MS, () => setNotedId(null));
  return { interrupted, onNoting: (noting) => setNotedId(noting ? approvalId : null) };
}
