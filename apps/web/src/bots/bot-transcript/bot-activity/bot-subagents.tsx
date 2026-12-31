import { Trace, TraceNote, TraceOutput, TraceStep } from '@oppenheimer/design-system-web';
import { Bot } from '@oppenheimer/design-system-web/icons';
import { firstLine, humaniseBotToolName } from '@oppenheimer/frontend-consumer';
import { ChatToolOutput } from '@oppenheimer/frontend-web';
import type { BotSubagentRun } from '@oppenheimer/shared/schemas/bot';
import { useTranslation } from 'react-i18next';
import { subagentFacts } from '../../lib/subagent-facts';

/**
 * The subagents a `delegate` call ran, under its line: a line per child with
 * its task and how long it took, how it ended in red when it did not
 * complete with why under it, each opening to what it answered (or why it failed), then the
 * tools it called and the tokens it spent on one line. They are the bot's
 * helpers inside one turn, not bots or sessions: nothing here links away.
 */
export function BotSubagents({ runs }: { runs: readonly BotSubagentRun[] }) {
  const { t } = useTranslation();
  return (
    <Trace className="pb-1">
      {runs.map((run, index) => {
        const { failed, meta } = subagentFacts(
          { state: run.status, durationMs: run.durationMs },
          t,
        );
        const tokens = t('bots.chat.activity.subagentTokens', {
          tokens: run.inputTokens + run.outputTokens,
        });
        const usage = [...run.toolCalls.map(humaniseBotToolName), tokens].join(', ');
        return (
          <TraceStep
            // A call's runs keep their order and never change once stored.
            // biome-ignore lint/suspicious/noArrayIndexKey: two tasks may read the same
            key={index}
            icon={<Bot />}
            title={run.task}
            failed={failed}
            error={failed ? firstLine(run.result) : undefined}
            meta={meta}
          >
            {run.result ? (
              <TraceOutput>
                <ChatToolOutput text={run.result} />
              </TraceOutput>
            ) : null}
            <TraceNote className="text-fg-subtle">{usage}</TraceNote>
          </TraceStep>
        );
      })}
    </Trace>
  );
}
