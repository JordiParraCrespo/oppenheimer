import type { ChatTurn } from '@oppenheimer/frontend-consumer';
import type { ChatStart } from '../../lib/chat-view';

/**
 * A session's start as the turn it is about to be: what the person sent, and
 * an agent at work with nothing said. Drawn by the same component as the turn
 * the agent then writes, so that one changes the words under it and moves nothing.
 */
export function startTurn({ task, since }: Pick<ChatStart, 'task' | 'since'>): ChatTurn {
  return {
    id: 'starting',
    prompt: task && { id: 'starting', text: task.text, files: task.files, images: [], at: since },
    steps: [],
    model: null,
    contextTokens: null,
    startedAt: since,
    lastAt: null,
    working: true,
  };
}
