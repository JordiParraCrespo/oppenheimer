import { useTimeout } from '@oppenheimer/frontend-core/react';
import type { PaneReading } from '../../lib/chat-view';

/**
 * How long an attached terminal may take to bring its session's chat before
 * the pane takes the host for one that never sends it (a runner from before
 * that agent's chat). One that does sends its first word as the terminal
 * attaches.
 */
const CHAT_COMES_MS = 5_000;

/** Tells the pane that its chat is not coming, once the link has been live that long without it. */
export function useNoChat({ coming, onNoChat }: PaneReading, linked: boolean): void {
  useTimeout(coming && linked ? 'waiting' : null, CHAT_COMES_MS, () => onNoChat?.());
}
