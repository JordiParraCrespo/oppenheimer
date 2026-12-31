import { TraceGroup } from '@oppenheimer/design-system-web';
import { UsersIcon } from '@oppenheimer/design-system-web/icons';
import { type ChatToolCall, subagentFailed, subagentStateOf } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';
import { ChatSubagentRow, type SubagentBlock } from './chat-subagent-row';

/**
 * The subagents a run of calls started (Claude Code's `Agent`, Codex's
 * `spawn_agent`, OpenCode's and Grok's `task`), on one line: how many, how
 * many of them are done while any runs, and how many failed. It is open to a
 * row for each while they work, and folds once the last one ends.
 */
export function ChatSubagents({ calls, Block }: { calls: ChatToolCall[]; Block: SubagentBlock }) {
  const { t } = useTranslation();
  const count = calls.length;
  const done = calls.filter((call) => subagentStateOf(call) !== 'running').length;
  const failed = calls.filter(subagentFailed).length;
  const running = done < count;

  function summary() {
    if (!running) return t('common.chat.tools.group.agents', { count });
    return done > 0
      ? t('common.chat.tools.live.agentsDone', { count, done })
      : t('common.chat.tools.live.agents', { count });
  }

  return (
    <TraceGroup
      key={running ? 'running' : 'ended'}
      live={running}
      defaultOpen={running}
      icon={<UsersIcon />}
      summary={summary()}
      failed={failed > 0 ? t('common.chat.tools.failedCount', { count: failed }) : undefined}
    >
      {calls.map((call) => (
        <ChatSubagentRow key={call.id} call={call} Block={Block} />
      ))}
    </TraceGroup>
  );
}
