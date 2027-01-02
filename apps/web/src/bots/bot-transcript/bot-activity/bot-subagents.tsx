import { TraceGroup } from '@oppenheimer/design-system-web';
import { UsersIcon } from '@oppenheimer/design-system-web/icons';
import { botSubagentFailed } from '@oppenheimer/frontend-consumer';
import type { BotSubagentRun } from '@oppenheimer/shared/schemas/bot';
import { useTranslation } from 'react-i18next';
import { BotSubagentStep } from './bot-subagent-step';

/**
 * The subagents a `delegate` call ran, folded into one line that says how many,
 * how many failed and why the call ran without asking (`note`), a line per
 * child inside. They are the bot's helpers inside one turn, not bots or
 * sessions: nothing here links away.
 */
export function BotSubagents({ runs, note }: { runs: readonly BotSubagentRun[]; note?: string }) {
  const { t } = useTranslation();
  const failures = runs.filter(botSubagentFailed).length;
  return (
    <li className="list-none">
      <TraceGroup
        icon={<UsersIcon />}
        summary={t('common.chat.tools.group.agents', { count: runs.length })}
        failed={failures > 0 ? t('common.chat.tools.failedCount', { count: failures }) : undefined}
        note={note}
      >
        {runs.map((run, index) => (
          // A call's runs keep their order and never change once stored.
          // biome-ignore lint/suspicious/noArrayIndexKey: two tasks may read the same
          <BotSubagentStep key={index} run={run} />
        ))}
      </TraceGroup>
    </li>
  );
}
