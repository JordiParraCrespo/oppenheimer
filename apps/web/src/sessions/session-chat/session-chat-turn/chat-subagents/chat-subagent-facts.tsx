import { type ChatToolCall, subagentSpanOf, subagentStateOf } from '@oppenheimer/frontend-consumer';
import { formatTokens, useLocale } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { ElapsedClock } from '../../../components/elapsed-clock';
import { formatChatElapsed } from '../../../lib/chat-view';

/**
 * What a subagent has spent, last on its line: its clock, ticking while it
 * runs, and the tokens it holds, each left out when it is not known.
 */
export function ChatSubagentFacts({ call }: { call: ChatToolCall }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const { from, to } = subagentSpanOf(call);
  const tokens = call.subagent?.tokens
    ? t('sessions.chat.subagents.tokens', { tokens: formatTokens(call.subagent.tokens, locale) })
    : null;
  if (from && subagentStateOf(call) === 'running') {
    return (
      <>
        <ElapsedClock since={from} ticking format={formatChatElapsed} />
        {tokens ? ` · ${tokens}` : null}
      </>
    );
  }
  const took = from && to ? formatChatElapsed(to.getTime() - from.getTime()) : null;
  return [took, tokens].filter(Boolean).join(' · ');
}
