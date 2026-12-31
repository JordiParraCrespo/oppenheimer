import { botSubagentFailed } from '@oppenheimer/frontend-consumer';
import type { BotSubagentProgressState } from '@oppenheimer/shared/schemas/bot';
import type { TFunction } from 'i18next';

/**
 * How a `delegate` call's child stands, beside its task, while it works and
 * once stored: the word for how it failed, drawn in red, and the rest, its
 * state while it has not ended or how long it took.
 */
export function subagentFacts(
  { state, durationMs }: { state: BotSubagentProgressState; durationMs: number | null },
  t: TFunction,
): { failed?: string; meta?: string } {
  const word = t(`bots.chat.activity.subagent.${state}`);
  if (state === 'queued' || state === 'running') return { meta: word };
  const took =
    durationMs === null
      ? undefined
      : t('bots.chat.activity.seconds', { count: Math.max(1, Math.round(durationMs / 1_000)) });
  return botSubagentFailed({ status: state })
    ? { failed: word, meta: took }
    : { meta: took ?? word };
}
