import { TaskCard, TaskSessionChip } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import { EXAMPLE_SESSIONS, EXAMPLE_STATE } from './lib/example-sessions';

const WITH_TASKS = EXAMPLE_SESSIONS.slice(0, 2);

/** Two cards of Plan's In progress column, each with the session working on it. */
export function LandingBoard() {
  const { t } = useTranslation();

  return (
    <div className="flex w-full max-w-sm flex-col gap-2.5 rounded-lg bg-canvas-recessed p-3 shadow-modal">
      <p className="px-1 text-sm font-medium">{t('public.landing.example.board.doing')}</p>
      {WITH_TASKS.map(({ key, branch, status }) => (
        <TaskCard
          key={key}
          title={t(`public.landing.example.sessions.${key}`)}
          project={t('public.landing.example.board.project')}
          session={
            <TaskSessionChip
              state={EXAMPLE_STATE[status]}
              word={t(`public.landing.example.status.${status}`)}
              name={branch}
            />
          }
        />
      ))}
    </div>
  );
}
