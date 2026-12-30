import type { ChatTurn } from './session-chat-types';

/** Under a second of writing is too little to give a fair speed. */
const SPEED_MIN_MS = 1000;

/**
 * How fast the model wrote in a turn, in output tokens a second, rounded:
 * none before it has written for a second, or from a host that sends no counts.
 */
export function speedOf(turn: ChatTurn): number | null {
  const output = turn.output;
  if (!output || output.ms < SPEED_MIN_MS) return null;
  return Math.round((output.tokens * 1000) / output.ms);
}

/** How long a turn's agent worked, up to when the turn ended, in milliseconds: the waits before a wake left out. */
export function workedMs(turn: ChatTurn): number | null {
  if (!turn.startedAt || !turn.lastAt) return null;
  return turn.lastAt.getTime() - turn.startedAt.getTime() - (turn.idleMs ?? 0);
}

/**
 * Where a live turn's clock counts from: its start, moved on by the time it
 * sat settled before a wake, so the clock says how long the agent has worked.
 */
export function workingSince(turn: ChatTurn): Date | null {
  if (!turn.startedAt) return null;
  return new Date(turn.startedAt.getTime() + (turn.idleMs ?? 0));
}
