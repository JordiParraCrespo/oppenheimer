import { ClaudeCodeMascot, Skeleton } from '@oppenheimer/design-system-web';
import {
  type SessionChat as Chat,
  modelName,
  sessionAgentLabel,
} from '@oppenheimer/frontend-consumer';
import { useChatFirstModel, useChatStart, useChatWorking } from '../hooks/use-session-chat';

/**
 * How Claude Code opens in its terminal, at the head of its chat: the mascot
 * and, beside it, the version, the model and the folder. The model is known
 * once the agent answers, so its line is kept from the start, a placeholder in
 * it while the agent works, and the messages under it do not move when it comes. The whole folder is in its `title`.
 */
export function SessionChatStart({ chat }: { chat: Chat }) {
  const start = useChatStart(chat);
  const model = modelName(useChatFirstModel(chat));
  const isModelComing = useChatWorking(chat) && !model;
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
        {start?.folder ? (
          <span className="truncate" title={start.folder}>
            {start.folder}
          </span>
        ) : null}
      </div>
    </div>
  );
}
