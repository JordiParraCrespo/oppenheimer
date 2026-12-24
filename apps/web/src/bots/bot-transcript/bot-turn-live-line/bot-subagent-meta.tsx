import type { BotSubagentProgress } from '@oppenheimer/shared/schemas/bot';
import { useTranslation } from 'react-i18next';
import { BotTurnClock } from '../bot-turn-clock';

/** Beside a child's task: its clock while it runs, else its state, with how long it took once it ended. */
export function BotSubagentMeta({ run }: { run: BotSubagentProgress }) {
  const { t } = useTranslation();
  if (run.state === 'running' && run.startedAt) {
    return <BotTurnClock since={new Date(run.startedAt)} />;
  }
  const state = t(`bots.chat.activity.subagent.${run.state}`);
  const ended = run.state !== 'queued' && run.state !== 'running';
  if (!ended || run.durationMs === null) return state;
  return `${state} · ${t('bots.chat.activity.seconds', {
    count: Math.max(1, Math.round(run.durationMs / 1_000)),
  })}`;
}
