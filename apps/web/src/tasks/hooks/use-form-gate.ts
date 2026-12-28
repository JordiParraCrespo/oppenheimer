import { useState } from 'react';
import { readGate } from '../lib/read-gate';

/**
 * `readGate` for a form that stays once drawn: the reads it needs can change
 * under it (what it edits is moved elsewhere meanwhile), and waiting for them
 * again would take away what was typed. A read that fails then is still
 * `failed`, to say above the form. `ready` is false while there is nothing to
 * draw a form for.
 */
export function useFormGate(reads: Parameters<typeof readGate>[0], ready = true) {
  const [drawn, setDrawn] = useState(false);
  const gate = readGate(reads);
  const waiting = !drawn && gate.waiting;
  if (!drawn && ready && !waiting && !gate.failed) setDrawn(true);
  return { drawn, waiting, failed: gate.failed };
}
