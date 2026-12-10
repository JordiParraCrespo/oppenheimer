'use client';
import { useCallback } from 'react';
import type { AttentionBucket } from '../modules/sessions/session-attention';
import { useConsumerApp } from './context';

/**
 * Sends one drawing of a session's pane, its time per hour so far. Not a
 * mutation: nothing on the screen reads the answer, and the clock that calls
 * it keeps its totals and sends them again when a send fails.
 */
export function useRecordSessionAttention(): (
  sessionId: string,
  spanId: string,
  buckets: AttentionBucket[],
  keepalive?: boolean,
) => Promise<void> {
  const app = useConsumerApp();
  return useCallback(
    (sessionId, spanId, buckets, keepalive) =>
      app.sessions.recordAttention(sessionId, spanId, buckets, keepalive),
    [app],
  );
}
