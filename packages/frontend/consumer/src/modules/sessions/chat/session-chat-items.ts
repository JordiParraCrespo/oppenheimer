import type {
  ChatItem,
  ChatItemStatus,
  ChatItemTurn,
  ChatTurnStatus,
} from '@oppenheimer/shared/schemas/chat-item';
import { isoOf, toolItem } from '../../chat/chat-items';
import { isAside } from './chat-asides';
import type { ChatStep, ChatToolCall, ChatTurn } from './session-chat-types';

/**
 * A session's chat (`SessionChat`'s turns, read off Claude Code's
 * transcript) in the one chat item model: each prompt a `user_message`, each
 * step the item it is, each call the item its classification names. Pure;
 * the turns already paired every call with its result.
 */
export function sessionChatItems(turns: readonly ChatTurn[]): ChatItemTurn[] {
  return turns.map((turn) => {
    const items: ChatItem[] = [];
    if (turn.prompt) {
      items.push({
        type: 'user_message',
        id: turn.prompt.id,
        status: 'completed',
        startedAt: isoOf(turn.prompt.at),
        completedAt: isoOf(turn.prompt.at),
        text: turn.prompt.text,
        attachments: turn.prompt.files,
      });
    }
    for (const step of turn.steps) items.push(itemOf(step));
    return {
      id: turn.id,
      status: turnStatus(turn),
      startedAt: isoOf(turn.startedAt),
      completedAt: turn.working ? null : isoOf(turn.lastAt),
      items,
    };
  });
}

function turnStatus(turn: ChatTurn): ChatTurnStatus {
  if (turn.working) return 'in_progress';
  const last = turn.steps.filter((step) => !isAside(step)).at(-1);
  const stopped = last?.kind === 'notice' && last.notice !== 'compacted';
  return stopped ? 'interrupted' : 'completed';
}

const CALL_STATUS: Record<ChatToolCall['status'], ChatItemStatus> = {
  running: 'in_progress',
  done: 'completed',
  failed: 'failed',
};

function itemOf(step: ChatStep): ChatItem {
  const at = isoOf(step.at);
  switch (step.kind) {
    case 'reply':
      return {
        type: 'agent_message',
        id: step.id,
        status: 'completed',
        startedAt: at,
        completedAt: at,
        text: step.text,
      };
    case 'thinking':
      return {
        type: 'reasoning',
        id: step.id,
        status: 'completed',
        startedAt: at,
        completedAt: at,
        text: step.text,
      };
    case 'notice':
      return {
        type: 'event',
        id: step.id,
        status: 'completed',
        startedAt: at,
        completedAt: at,
        event: step.notice === 'cut' ? 'interrupted' : step.notice,
        text: null,
      };
    case 'model':
      return {
        type: 'event',
        id: step.id,
        status: 'completed',
        startedAt: at,
        completedAt: at,
        event: 'notice',
        text: step.model,
      };
    case 'recap':
      return {
        type: 'event',
        id: step.id,
        status: 'completed',
        startedAt: at,
        completedAt: at,
        event: 'notice',
        text: step.text,
      };
    case 'output':
      return {
        type: 'event',
        id: step.id,
        status: step.failed ? 'failed' : 'completed',
        startedAt: at,
        completedAt: at,
        event: 'command_output',
        text: step.text,
      };
    case 'file':
      return {
        type: 'event',
        id: step.id,
        status: 'completed',
        startedAt: at,
        completedAt: at,
        event: 'file_shared',
        text: step.file.caption ?? step.file.name,
      };
    case 'visual': {
      const spec = step.spec as { title?: unknown } | null;
      return {
        type: 'event',
        id: step.id,
        status: 'completed',
        startedAt: at,
        completedAt: at,
        event: 'visual_shown',
        text: typeof spec?.title === 'string' ? spec.title : null,
      };
    }
    case 'task':
      return {
        type: 'event',
        id: step.id,
        status: step.status === 'completed' ? 'completed' : 'failed',
        startedAt: at,
        completedAt: at,
        event: 'task_ended',
        text: step.summary,
      };
    case 'tool': {
      const { call } = step;
      return toolItem(
        call,
        {
          id: call.id,
          tool: call.name,
          status: CALL_STATUS[call.status],
          startedAt: call.startedAt,
          completedAt: call.finishedAt,
          output: call.output,
        },
        {
          diff: call.diff,
          todos: call.todos,
          plan: call.plan,
          questions: call.questions?.map((question) => question.question),
        },
      );
    }
  }
}
