import { Button } from '@oppenheimer/design-system-web';
import type { ProjectEntity } from '@oppenheimer/frontend-consumer';
import { useHosts } from '@oppenheimer/frontend-consumer/react';
import { useErrorMessage } from '@oppenheimer/frontend-core/react';
import { useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import { useController } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useConsoleDialog } from '@/lib/console';
import { PROJECT_FILLED } from '../../../../lib/new-session-draft';
import { toProjectOptions } from '../../../../lib/session-options';
import { useLandingFillable, useNewSessionDraft } from '../hooks/use-new-session-form';
import { useSearchPick } from '../hooks/use-search-pick';
import { useLandingPick } from './hooks/use-landing-pick';
import { useProjectFill } from './hooks/use-project-fill';
import { useProjectRows } from './hooks/use-project-rows';
import { ProjectSelect } from './project-select';

/**
 * The project chip, over New session's box because picking a project prefills
 * the host, the repository and the agent (`useProjectFill`); for a folder
 * session it is optional and only files the session. What it shows and offers
 * is `useProjectRows`. Of the hosts it subscribes only to whether the list has
 * answered, because a pick before then would drop the project's default host
 * as if it were gone. It draws no focus outline, because the user asked for
 * none on it: focus moved with the keys shows the hover wash, and focus left
 * by the mouse shows nothing.
 */
export function NewSessionProject() {
  const { t } = useTranslation();
  const { control } = useNewSessionDraft();
  const { field } = useController({ control, name: 'projectId' });
  const dialogs = useConsoleDialog();
  const [created, setCreated] = useState<string | undefined>();
  const fillable = useLandingFillable();
  const search = useSearch({ from: '/_authenticated/sessions/new' });
  const resolveError = useErrorMessage();

  // The sidebar's "New session here" names the project in the address; the
  // dialog names the one it made. Either is picked once the lists can.
  const namedId = created ?? search.project;
  const rows = useProjectRows(field.value, namedId);
  // A boolean that flips once, so the settle re-renders this chip once and a
  // refetch that changes the rows never does.
  const { data: hostsReady } = useHosts({ select: () => true });
  const fill = useProjectFill(field.onChange);

  /** A project picked on the screen or named by the address: all its defaults. */
  const pick = (next: ProjectEntity) => fill(next, PROJECT_FILLED);
  useSearchPick(namedId, rows.known, hostsReady === true, pick);

  // With neither, the project the chip starts on — remembered, or Unassigned —
  // fills only the chips the last visit left empty: the last choice wins over
  // the project's default, so a visit opens on what was picked last.
  useLandingPick(rows.value, rows.known, hostsReady === true, Boolean(search.project), (next) =>
    fill(next, fillable),
  );

  return (
    <ProjectSelect
      projects={toProjectOptions(rows.offered, {
        noRepositories: t('sessions.new.project.noRepositories'),
        unassigned: t('projects.unassigned'),
      })}
      value={rows.value}
      onValueChange={(id) => {
        const next = rows.offered.find((candidate) => candidate.id === id);
        if (next) pick(next);
      }}
      onNewProject={() =>
        dialogs.open({ kind: 'project', onSaved: (project) => setCreated(project.id) })
      }
      loading={rows.loading}
      search={{
        onQueryChange: rows.search,
        more: rows.more > 0 ? t('common.projectPicker.more', { count: rows.more }) : undefined,
      }}
      failure={
        rows.failure ? (
          <>
            {resolveError(rows.failure, t('sessions.new.project.failed')).message}
            <Button size="sm" variant="outline" onClick={rows.retry}>
              {t('common.retry')}
            </Button>
          </>
        ) : undefined
      }
      variant="tab"
      className="focus-visible:outline-none [:root:not([data-pointer-focus])_&]:focus-visible:bg-hover-surface"
    />
  );
}
