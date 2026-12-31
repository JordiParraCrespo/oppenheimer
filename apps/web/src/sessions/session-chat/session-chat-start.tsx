import { ClaudeCodeMascot, Skeleton } from '@oppenheimer/design-system-web';
import {
  type SessionChat as Chat,
  modelName,
  sessionAgentLabel,
} from '@oppenheimer/frontend-consumer';
import { useChatPhase, useChatStart } from '../hooks/use-session-chat';

/**
 * How Claude Code opens in its terminal, at the head of its chat: the mascot
 * and, beside it, the version, the model and the folder. The folder is known
 * once the first message is in the transcript and the model once the agent
 * answers; a placeholder holds each one's line until then, and the line stays
 * where neither comes (a runner that sends no folder), so the messages under
 * them do not move. The whole folder is in its `title`.
 */
export function SessionChatStart({ chat }: { chat: Chat }) {
  const start = useChatStart(chat);
  const phase = useChatPhase(chat);
  const model = modelName(start?.model ?? null);
  const folder = start?.folder;
  const isModelComing = phase !== 'settled' && !model;
  const isFolderComing = phase === 'sending' && !folder;
  return (
    <div className="flex items-center gap-4 text-sm text-fg-muted">
      <ClaudeCodeMascot />
      <div className="flex min-w-0 flex-col">
        <span>
          <span className="font-medium text-fg">{sessionAgentLabel('claude-code')}</span>
          {start?.version ? ` v${start.version}` : null}
        </span>
        <span className="flex min-h-lh items-center">
          {isModelComing ? <Skeleton shape="sm" className="h-3 w-16" /> : model}
        </span>
        <span className="flex min-h-lh items-center">
          {isFolderComing ? <Skeleton shape="sm" className="h-3 w-40" /> : null}
          {folder ? (
            <span className="truncate" title={folder}>
              {folder}
            </span>
          ) : null}
        </span>
      </div>
    </div>
  );
}
