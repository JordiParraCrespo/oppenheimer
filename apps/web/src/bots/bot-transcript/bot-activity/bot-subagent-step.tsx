import { TraceNote, TraceOutput, TraceStep } from '@oppenheimer/design-system-web';
import { Bot } from '@oppenheimer/design-system-web/icons';
import { firstLine, humaniseBotToolName } from '@oppenheimer/frontend-consumer';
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
  const why = causeText(
    { reason: firstLine(run.result), cause: run.cause },
    t,
    chatCauseFormat(locale),
  );
  const spent = run.inputTokens + run.outputTokens;
  const tokens =
    spent > 0 && t('bots.chat.activity.subagentTokens', { tokens: formatTokens(spent, locale) });
  const facts = [meta, tokens].filter(Boolean).join(' · ');
  const called = run.toolCalls.map(humaniseBotToolName).join(', ');
  const body =
    called || run.result ? (
      <>
        {called ? <TraceNote className="text-fg-subtle text-xs">{called}</TraceNote> : null}
        {run.result ? (
          <TraceOutput>
            <ChatToolOutput text={run.result} />
          </TraceOutput>
        ) : null}
      </>
    ) : null;
  return (
    <TraceStep
      icon={<Bot />}
      title={run.task}
      failed={failed}
      error={failed ? (why ?? undefined) : undefined}
      meta={facts}
    >
      {body}
    </TraceStep>
  );
}
