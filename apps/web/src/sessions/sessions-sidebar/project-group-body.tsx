import { SidebarEmptyRow } from '@oppenheimer/design-system-web';
import type { ProjectEntity, SessionEntity } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';
import { emptyMessage } from '../lib/session-groups';
import { SessionRows } from './session-rows';

/** What a project's group draws while it is open: its rows, or why it has none. */
export function ProjectGroupBody({
  project,
  sessions,
  narrowed,
  query,
  onNewSessionHere,
  onShare,
  onDelete,
  onWrite,
}: {
  project: ProjectEntity | null;
  sessions: SessionEntity[];
  narrowed: boolean;
  query: string;
  onNewSessionHere: (project: ProjectEntity) => void;
  onShare: (session: SessionEntity) => void;
  onDelete: (session: SessionEntity) => void;
  onWrite: (error: Error | null) => void;
}) {
  const { t } = useTranslation();
  if (sessions.length === 0) {
    return (
      <SidebarEmptyRow>
        {emptyMessage(t, narrowed, query)}{' '}
        {project && !narrowed ? (
          <button type="button" onClick={() => onNewSessionHere(project)}>
            {t('sessions.sidebar.startOne')}
          </button>
        ) : null}
      </SidebarEmptyRow>
    );
  }
  return (
    <SessionRows
      sessions={sessions}
      dragDisabled={!project}
      onShare={onShare}
      onDelete={onDelete}
      onWrite={onWrite}
    />
  );
}
