import { AgentMark, StatusDot } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import { EXAMPLE_SESSIONS, EXAMPLE_STATE } from './lib/example-sessions';

/** Four sessions on one repository, each with its agent, its branch and where it stands. */
export function LandingSessions() {
  const { t } = useTranslation();

  return (
    <div className="w-full max-w-md divide-y divide-border-subtle rounded-lg bg-card px-4 shadow-modal">
      {EXAMPLE_SESSIONS.map(({ key, agent, branch, status }) => (
        <div key={key} className="flex items-center gap-3 py-3">
          <AgentMark agent={agent} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-operate font-medium">
              {t(`public.landing.example.sessions.${key}`)}
            </p>
            <p className="truncate font-mono text-xs text-fg-subtle">{branch}</p>
          </div>
          <StatusDot state={EXAMPLE_STATE[status]} density="compact" className="shrink-0">
            {t(`public.landing.example.status.${status}`)}
          </StatusDot>
        </div>
      ))}
    </div>
  );
}
