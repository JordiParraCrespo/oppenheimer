import type { ChatTurn } from '@oppenheimer/frontend-consumer';
import type { ChatStart } from '../../lib/chat-view';

/** The start's own turn, and the key the first turn keeps once it takes its place. */
const STARTING = 'starting';

/** A turn of the column: what it is keyed by, and the start it stands for while the agent has written none. */
export interface DrawnTurn {
  id: string;
  key: string;
  start: ChatStart | null;
}

/**
 * The turns the column draws, with a session's start among them: alone until
 * the agent writes its first turn, which then keeps the start's key, so what
 * the person sent stays the same element on the page and never moves. A
 * start on no task has no turn to draw.
 *
 * `first` is how many turns the chat holds above the ones `shown`.
 */
export function drawnTurns(
  shown: readonly string[],
  { start, first }: { start: ChatStart | null; first: number },
): DrawnTurn[] {
  const hasStartTurn = Boolean(start?.task);
  if (hasStartTurn && shown.length === 0) return [{ id: STARTING, key: STARTING, start }];
  return shown.map((id, index) => ({
    id,
    key: hasStartTurn && first + index === 0 ? STARTING : id,
    start: null,
  }));
}

/**
 * A session's start as the turn it is about to be: what the person sent, and
 * an agent at work with nothing said. Drawn by the same component as the turn
 * the agent then writes, so that one changes the words under it and moves
 * nothing; only the paths its files reached the agent by, which the transcript
 * holds after the words, are added to what was sent.
 */
export function startTurn({ task, since }: Pick<ChatStart, 'task' | 'since'>): ChatTurn {
  return {
    id: STARTING,
    prompt: task && { id: STARTING, text: task.text, files: task.files, images: [], at: since },
    steps: [],
    model: null,
    contextTokens: null,
    startedAt: since,
    lastAt: null,
    working: true,
  };
}
