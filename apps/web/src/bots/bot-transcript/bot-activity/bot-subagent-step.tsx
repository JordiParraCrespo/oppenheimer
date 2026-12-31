import { TraceNote, TraceOutput, TraceStep } from '@oppenheimer/design-system-web';
import { Bot } from '@oppenheimer/design-system-web/icons';
import { botSubagentFailure, humaniseBotToolName } from '@oppenheimer/frontend-consumer';
import { ChatToolOutput, formatTokens, useLocale } from '@oppenheimer/frontend-web';
import type { BotSubagentRun } from '@oppenheimer/shared/schemas/bot';
import { useTranslation } from 'react-i18next';
import { causeText, chatCauseFormat } from '../../lib/cause-text';
import { subagentFacts } from '../../lib/subagent-facts';

/**
 * One child of a `delegate` call: its task, how long it took and the tokens it
 * spent (left out when none were reported), how it ended in red when it did
 * not complete with why under it. It opens to the tools it called and what it
 * answered, when it has either.
 */
export function BotSubagentStep({ run }: { run: BotSubagentRun }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const { failed, meta } = subagentFacts({ state: run.status, durationMs: run.durationMs }, t);
  const failure = botSubagentFailure(run);
  const why = failure && causeText(failure, t, chatCauseFormat(locale));
  // Why is on its line already, so opening it shows only what it wrote.
  const said = run.cause ? run.written : run.result;
  const spent = run.inputTokens + run.outputTokens;
  const tokens =
    spent > 0 && t('bots.chat.activity.subagentTokens', { tokens: formatTokens(spent, locale) });
  const facts = [meta, tokens].filter(Boolean).join(' · ');
  const called = run.toolCalls.map(humaniseBotToolName).join(', ');
  const body =
    called || said ? (
      <>
        {called ? <TraceNote className="text-fg-subtle text-xs">{called}</TraceNote> : null}
        {said ? (
          <TraceOutput>
            <ChatToolOutput text={said} />
          </TraceOutput>
        ) : null}
      </>
    ) : null;
  return (
    <TraceStep
      icon={<Bot />}
      title={run.task}
      failed={failed}
      error={why ?? undefined}
      meta={facts}
    >
      {body}
    </TraceStep>
  );
}
