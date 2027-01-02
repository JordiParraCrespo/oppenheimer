import { StatusDot } from '@oppenheimer/design-system-web';
import type { BotRoutineRun } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';
import { routineRunLine } from './lib/routine-health';

/**
 * A routine's latest runs on its card, newest first: whether each ran, how it
 * ended for you, and its Inbox notice beside it, so a quiet run, a skip and a
 * notice that never arrived each read as what they were.
 */
export function RoutineRecentRuns({
  runs,
  moment,
}: {
  runs: readonly BotRoutineRun[];
  moment: (at: Date) => string;
}) {
  const { t } = useTranslation();
  if (runs.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[12px] font-medium text-fg-subtle">
        {t('bots.settings.routines.recent')}
      </span>
      <ul className="flex flex-col gap-1">
        {runs.map((run) => {
          const line = routineRunLine(run, t);
          const said = line.notice ? `${line.text} · ${line.notice}` : line.text;
          return (
            <li
              key={run.id}
              title={said}
              className="flex min-w-0 items-center justify-between gap-3"
            >
              <StatusDot state={line.state} density="compact" className="min-w-0 text-[12.5px]">
                {said}
              </StatusDot>
              <span className="figures shrink-0 font-mono text-[11.5px] text-fg-subtle">
                {moment(run.createdAt)}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
