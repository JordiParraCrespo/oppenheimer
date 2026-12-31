import { TraceGroup, TraceNote, TraceStep } from '@oppenheimer/design-system-web';
import { Bot, Clock, UsersIcon } from '@oppenheimer/design-system-web/icons';
import { humaniseBotToolName } from '@oppenheimer/frontend-consumer';
import type { BotSubagentProgress } from '@oppenheimer/shared/schemas/bot';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { subagentFacts } from '../../lib/subagent-facts';
import { BotTurnClock } from '../bot-turn-clock';

/**
 * The `delegate` call running now, its children on the line's rail as they
 * work: a line per child with its task, whether it waits, runs (its clock
 * beside it) or ended (how long it took, and how when it failed), each opening to the tools
 * it has called so far. Once the call ends its stored line draws them instead
 * (`BotSubagents`).
 */
export function BotSubagentsLive({
  summary,
  clock,
  runs,
}: {
  /** "Running 3 subagents · 1 done". */
  summary: string;
  /** The turn's clock, when it draws one. */
  clock: ReactNode;
  runs: readonly BotSubagentProgress[];
}) {
  const { t } = useTranslation();
  return (
    <TraceGroup live defaultOpen icon={<UsersIcon />} summary={summary} meta={clock}>
      {runs.map((run, index) => {
        const { failed, meta } = subagentFacts(run, t);
        return (
          <TraceStep
            // A call's children keep their order for its whole run.
            // biome-ignore lint/suspicious/noArrayIndexKey: two tasks may read the same
            key={index}
            live={run.state === 'running'}
            icon={run.state === 'queued' ? <Clock /> : <Bot />}
            title={run.task}
            failed={failed}
            meta={
              run.state === 'running' && run.startedAt ? (
                <BotTurnClock since={new Date(run.startedAt)} />
              ) : (
                meta
              )
            }
          >
            <TraceNote>
              {run.toolCalls.length > 0
                ? t('bots.chat.activity.subagentCalled', {
                    tools: run.toolCalls.map(humaniseBotToolName).join(', '),
                  })
                : t('bots.chat.activity.subagentNoCalls')}
            </TraceNote>
          </TraceStep>
        );
      })}
    </TraceGroup>
  );
}
