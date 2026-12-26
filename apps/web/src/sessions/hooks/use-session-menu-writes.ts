import type { ProjectEntity, SessionEntity } from '@oppenheimer/frontend-consumer';
import {
  useMoveSession,
  useProjectsSnapshot,
  useSetSessionHidden,
  useSetSessionsMuted,
} from '@oppenheimer/frontend-consumer/react';
import { notifySuccess } from '@oppenheimer/frontend-web';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * The writes a session's menu makes wherever it opens (its sidebar row, its
 * tab), and what each says once it lands: mute, move and hide, so the two
 * menus never disagree. `onWrite` hears every one settle: its error, or null.
 *
 * The toasts are the hooks' own, not `mutate`'s: a moved row lands in another
 * group, and the row that asked unmounts before the write settles.
 */
export function useSessionMenuWrites(onWrite: (error: Error | null) => void) {
  const { t } = useTranslation();
  // Read, not subscribed to: only a move's toast names a project, and a closed
  // menu then pays nothing when one changes. The move pane searches them itself.
  const projectsSnapshot = useProjectsSnapshot();
  const mute = useSetSessionsMuted({
    onSuccess: ({ reason }) => onWrite(reason),
    onError: onWrite,
  });
  const movedTo = useRef<ProjectEntity | null>(null);
  const move = useMoveSession({
    onSuccess: (moved, { projectId }) => {
      onWrite(null);
      // The pick, which may be past the walk of every project; else the walk.
      const target =
        (movedTo.current?.id === projectId ? movedTo.current : undefined) ??
        projectsSnapshot()?.find((project) => project.id === projectId);
      const project = target?.isUnassigned ? t('projects.unassigned') : (target?.name ?? '');
      notifySuccess('sessionMoved', { name: moved.name, project });
    },
    onError: onWrite,
  });
  const visibility = useSetSessionHidden({
    onSuccess: (changed, { hidden }) => {
      onWrite(null);
      notifySuccess(hidden ? 'sessionHidden' : 'sessionShown', { name: changed.name });
    },
    onError: onWrite,
  });

  return {
    setMuted: (session: SessionEntity, muted: boolean) => mute.mutate({ ids: [session.id], muted }),
    setHidden: (session: SessionEntity, hidden: boolean) =>
      visibility.mutate({ id: session.id, hidden }),
    /** The project just picked, so the move's toast can name one the walk never reached. */
    pickProject: (project: ProjectEntity) => {
      movedTo.current = project;
    },
    move: (session: SessionEntity, projectId: string) => move.mutate({ id: session.id, projectId }),
  };
}
