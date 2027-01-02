import { Trace, TraceGroup } from '@oppenheimer/design-system-web';
import { Search } from '@oppenheimer/design-system-web/icons';
import { type ChatToolCall, exploredPartsOf } from '@oppenheimer/frontend-consumer';
import { ChatExploredTitle, useExploredLine } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { isOneSort, summaryOf } from '../../../lib/chat-call-words';
import { ChatToolLive } from './chat-tool-live';
import { ChatToolRow } from './chat-tool-row';
import { chatToolIcon } from './lib/chat-icons';

/**
 * A run of calls the agent made one after another, folded into one line that
 * says what they did ("Called Claude in Chrome 2 times, ran 1 command"), the
 * failures in red; the line opens to the calls. It stays folded while the agent is still in it,
 * so a long run never pushes its words off screen: each call in flight is a
 * line under it (`ChatToolLive`), and none is counted as done before it is. A
 * run that only looked around (`explored`) says so instead of counting,
 * "Explored" ("Exploring" while it is still at it) with what it read, searched and listed after it, and opens to the same rows.
 */
export function ChatToolGroup({
  calls,
  live,
  explored = false,
}: {
  calls: ChatToolCall[];
  live: boolean;
  explored?: boolean;
}) {
  const { t } = useTranslation();
  const exploredLine = useExploredLine();
  const running = live ? calls.filter((call) => call.status === 'running') : [];
  const done = calls.filter((call) => !running.includes(call));
  const failed = calls.filter((call) => call.status === 'failed').length;
  const [only] = done;
  // A run still exploring keeps its heading over the one call it has done.
  const grouped = done.length > 1 || (explored && running.length > 0 && done.length > 0);

  const Icon = explored ? Search : chatToolIcon(isOneSort(done) && only ? only.kind : 'other');

  return (
    <Trace>
      {!grouped && only ? <ChatToolRow call={only} /> : null}
      {grouped ? (
        <TraceGroup
          icon={<Icon />}
          summary={explored ? <ChatExploredTitle live={running.length > 0} /> : summaryOf(done, t)}
          detail={explored ? exploredLine(exploredPartsOf(done)) : undefined}
          // Says calls, since the words beside it may count files.
          failed={failed > 0 ? t('sessions.chat.summary.failed', { count: failed }) : undefined}
        >
          {done.map((call) => (
            <ChatToolRow key={call.id} call={call} />
          ))}
        </TraceGroup>
      ) : null}
      {running.map((call) => (
        <ChatToolLive key={call.id} call={call} />
      ))}
    </Trace>
  );
}
