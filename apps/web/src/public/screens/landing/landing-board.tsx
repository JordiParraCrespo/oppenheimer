import { TaskCard, TaskSessionChip } from '@oppenheimer/design-system-web';
import { useLandingCopy } from './hooks/use-landing-copy';
import { EXAMPLE_SESSIONS, EXAMPLE_STATE } from './lib/example-sessions';

const WITH_TASKS = EXAMPLE_SESSIONS.slice(0, 2);

/** Two cards of Plan's In progress column, each with the session working on it. */
export function LandingBoard() {
  const { t } = useLandingCopy();

  return (
    <div className="flex w-full max-w-sm flex-col gap-2.5 rounded-lg bg-canvas-recessed p-3 shadow-modal">
      <p className="px-1 text-sm font-medium">{t('example.board.doing')}</p>
      {WITH_TASKS.map(({ key, branch, status }) => (
        <TaskCard
          key={key}
          title={t(`example.sessions.${key}`)}
          project={t('example.board.project')}
          session={
            <TaskSessionChip
              state={EXAMPLE_STATE[status]}
              word={t(`example.status.${status}`)}
              name={branch}
            />
          }
        />
      ))}
    </div>
  );
}
