import { TraceGroup, TraceNote, TraceOutput, TraceStep } from '@oppenheimer/design-system-web';
import { Bot, UsersIcon } from '@oppenheimer/design-system-web/icons';
import { firstLine, humaniseBotToolName } from '@oppenheimer/frontend-consumer';
import { ChatToolOutput, formatTokens, useLocale } from '@oppenheimer/frontend-web';
import type { BotSubagentRun } from '@oppenheimer/shared/schemas/bot';
import { useTranslation } from 'react-i18next';
import { subagentFacts } from '../../lib/subagent-facts';

/**
 * The subagents a `delegate` call ran, folded into one line that says how many
 * and how many failed: a line per child with its task, how long it took and the
 * tokens it spent, how it ended in red when it did not complete with why under
 * it, each opening to the tools it called and what it answered. They are the
 * bot's helpers inside one turn, not bots or sessions: nothing here links away.
 */
export function BotSubagents({ runs }: { runs: readonly BotSubagentRun[] }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const failures = runs.filter((run) => run.status !== 'completed').length;
  return (
    <li className="list-none">
      <TraceGroup
        icon={<UsersIcon />}
        summary={t('common.chat.tools.group.agents', { count: runs.length })}
        failed={failures > 0 ? t('common.chat.tools.failedCount', { count: failures }) : undefined}
      >
        {runs.map((run, index) => {
          const { failed, meta } = subagentFacts(
            { state: run.status, durationMs: run.durationMs },
            t,
          );
          const tokens = t('bots.chat.activity.subagentTokens', {
            tokens: formatTokens(run.inputTokens + run.outputTokens, locale),
          });
          return (
            <TraceStep
              // A call's runs keep their order and never change once stored.
              // biome-ignore lint/suspicious/noArrayIndexKey: two tasks may read the same
              key={index}
              icon={<Bot />}
              title={run.task}
              failed={failed}
              error={failed ? firstLine(run.result) : undefined}
              meta={[meta, tokens].filter(Boolean).join(' · ')}
            >
              {run.toolCalls.length > 0 ? (
                <TraceNote className="text-fg-subtle text-xs">
                  {run.toolCalls.map(humaniseBotToolName).join(', ')}
                </TraceNote>
              ) : null}
              {run.result ? (
                <TraceOutput>
                  <ChatToolOutput text={run.result} />
                </TraceOutput>
              ) : null}
            </TraceStep>
          );
        })}
      </TraceGroup>
    </li>
  );
}
