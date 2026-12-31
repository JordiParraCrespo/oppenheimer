import { TraceStep } from '@oppenheimer/design-system-web';
import type { ChatToolCall } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';
import { ElapsedClock } from '../../../components/elapsed-clock';
import { liveWords } from '../../../lib/chat-call-words';
import { formatChatElapsed } from '../../../lib/chat-view';
import { ChatCommandTail } from './chat-command-tail';
import { ChatToolTarget } from './chat-tool-target';
import { ChatToolTitle } from './chat-tool-title';
import { chatToolIcon } from './lib/chat-icons';

/**
 * A call in flight: what it is doing now, in the present tense, with its
 * clock running, and for a command what it last printed under it, off the
 * terminal (`ChatCommandTail`).
 */
export function ChatToolLive({ call }: { call: ChatToolCall }) {
  const { t } = useTranslation();
  const Icon = chatToolIcon(call.kind);
  return (
    <>
      <TraceStep
        live
        icon={<Icon />}
        title={<ChatToolTitle call={call} words={liveWords(call, t)} />}
        target={<ChatToolTarget call={call} />}
        meta={
          call.startedAt ? (
            <ElapsedClock since={call.startedAt} ticking format={formatChatElapsed} />
          ) : undefined
        }
      />
      {call.kind === 'command' ? <ChatCommandTail command={call.target} /> : null}
    </>
  );
}
