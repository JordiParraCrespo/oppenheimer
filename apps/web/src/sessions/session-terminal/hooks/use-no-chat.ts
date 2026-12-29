import { useTimeout } from '@oppenheimer/frontend-core/react';
import type { PaneReading } from '../../lib/chat-view';

/**
 * How long an attached terminal may take to bring its session's chat before
 * the pane takes the host for one that never sends it (a runner from before
 * that agent's chat). One that does sends its first word as the terminal
 * attaches.
 */
const CHAT_COMES_MS = 5_000;

/** When an attached terminal without its chat is worth asking about: well past the frame it comes in. */
const CHAT_LATE_MS = 500;

/**
 * Tells the pane that its chat is late, and then that it is not coming, by how
 * long the link has been live without it.
 */
export function useNoChat({ coming, onChatLate, onNoChat }: PaneReading, linked: boolean): void {
  const waiting = coming && linked ? 'waiting' : null;
  useTimeout(waiting, CHAT_LATE_MS, () => onChatLate?.());
  useTimeout(waiting, CHAT_COMES_MS, () => onNoChat?.());
}
