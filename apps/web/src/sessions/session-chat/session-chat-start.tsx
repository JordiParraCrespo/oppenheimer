import { ClaudeCodeMascot } from '@oppenheimer/design-system-web';
import {
  type SessionChat as Chat,
  modelName,
  sessionAgentLabel,
} from '@oppenheimer/frontend-consumer';
import { useChatFirstModel, useChatStart } from '../hooks/use-session-chat';

/**
 * How Claude Code opens in its terminal, at the head of its chat: the mascot
 * and, beside it, the version, the model and the folder. The model is known
 * once the agent answers, so its line is kept from the start and the messages
 * under it do not move when it comes. The whole folder is in its `title`.
 */
export function SessionChatStart({ chat }: { chat: Chat }) {
  const start = useChatStart(chat);
  const model = modelName(useChatFirstModel(chat));
  return (
    <div className="flex items-center gap-4 text-sm text-fg-muted">
      <ClaudeCodeMascot />
      <div className="flex min-w-0 flex-col">
        <span>
          <span className="font-medium text-fg">{sessionAgentLabel('claude-code')}</span>
          {start?.version ? ` v${start.version}` : null}
        </span>
        <span className="min-h-lh">{model}</span>
        {start?.folder ? (
          <span className="truncate" title={start.folder}>
            {start.folder}
          </span>
        ) : null}
      </div>
    </div>
  );
}
