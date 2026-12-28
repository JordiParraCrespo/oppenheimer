import type { BotSubagentProgress } from '@oppenheimer/shared/schemas/bot';
import type { TFunction } from 'i18next';

/**
 * How a child stands, beside its task: its state, with how long it took once
 * it ended. A string, not an element: `TraceStep` repeats a string whole in
 * the tooltip of a line too narrow for it.
 */
export function subagentStateText(run: BotSubagentProgress, t: TFunction): string {
  const state = t(`bots.chat.activity.subagent.${run.state}`);
  const ended = run.state !== 'queued' && run.state !== 'running';
  if (!ended || run.durationMs === null) return state;
  return `${state} · ${t('bots.chat.activity.seconds', {
    count: Math.max(1, Math.round(run.durationMs / 1_000)),
  })}`;
}
