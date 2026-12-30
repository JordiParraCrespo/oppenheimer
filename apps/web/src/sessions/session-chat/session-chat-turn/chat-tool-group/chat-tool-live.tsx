import { ToolCallLive } from '@oppenheimer/design-system-web';
import { type ChatToolCall, commandPurposeOf } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';
import { ElapsedClock } from '../../../components/elapsed-clock';
import { formatChatElapsed, groupKindOf } from '../../../lib/chat-view';
import { ChatCommandTail } from './chat-command-tail';
import { ChatToolTarget } from './chat-tool-target';

/**
 * A call in flight: what it is doing now, in the present tense, with its
 * clock running, and for a command what it last printed under it, off the
 * terminal (`ChatCommandTail`).
 */
export function ChatToolLive({ call }: { call: ChatToolCall }) {
  const { t } = useTranslation();
  // As on a settled row: a command's own words lead, the command goes quiet.
  const purpose = commandPurposeOf(call);
  return (
    <>
      <ToolCallLive
        verb={purpose ?? t(`sessions.chat.verbLive.${groupKindOf(call.kind)}`)}
        target={
          purpose && call.target ? (
            <span title={call.target} className="text-fg-subtle">
              {call.target}
            </span>
          ) : (
            <ChatToolTarget call={call} />
          )
        }
        elapsed={
          call.startedAt ? (
            <ElapsedClock since={call.startedAt} ticking format={formatChatElapsed} />
          ) : undefined
        }
      />
      {call.kind === 'command' ? <ChatCommandTail command={call.target} /> : null}
    </>
  );
}
