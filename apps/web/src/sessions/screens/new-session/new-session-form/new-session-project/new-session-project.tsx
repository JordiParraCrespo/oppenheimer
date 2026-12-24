import { Button } from '@oppenheimer/design-system-web';
import type { ProjectEntity } from '@oppenheimer/frontend-consumer';
import {
  useHosts,
  useHostsSnapshot,
  useProject,
  useProjectPicker,
  useProjects,
  useProjectsBySlugs,
  useProjectsStoppedShort,
} from '@oppenheimer/frontend-consumer/react';
import { useErrorMessage } from '@oppenheimer/frontend-core/react';
import { UNASSIGNED_SLUG } from '@oppenheimer/frontend-web';
import { useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import { useController } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useConsoleDialog } from '@/lib/console';
import { onlyFields, PROJECT_FILLED, type ProjectFilled } from '../../../../lib/new-session-draft';
import { projectPrefill, toProjectOptions } from '../../../../lib/session-options';
import { useLandingFillable, useNewSessionDraft } from '../hooks/use-new-session-form';
import { useSearchPick } from '../hooks/use-search-pick';
import { useLandingPick } from './hooks/use-landing-pick';
import { ProjectSelect } from './project-select';

/**
 * The project chip, over New session's box because picking a project prefills
 * the host, the repository and the agent; for a folder session it is optional
 * and only files the session. The hosts are read only at pick time, so a host
 * refetch does not re-render it; it subscribes only to whether that list has
 * answered, because a pick before then would drop the project's default host
 * as if it were gone.
 *
 * The chip's rows are the API's answer to what is typed (the first matches,
 * and how many more there are), the picked project and Unassigned beside
 * them: the picked one is read by its id, so a pick past the first matches
 * still reads by name. Which project the draft holds, and what a pick fills,
 * is looked up in the workspace's projects (`useProjects`) and in the projects
 * read by id, so a pick past the walk of every project keeps its place.
 */
export function NewSessionProject() {
  const { t } = useTranslation();
  const { control, setValue, getValues } = useNewSessionDraft();
  const { field } = useController({ control, name: 'projectId' });
  const dialogs = useConsoleDialog();
  const [created, setCreated] = useState<string | undefined>();
  const fillable = useLandingFillable();

  const search = useSearch({ from: '/_authenticated/sessions/new' });
  const resolveError = useErrorMessage();
  const projects = useProjects();
  // Unassigned is the oldest project, so the walk (newest first) may stop before it: read by its
  // address name then.
  const walkedUnassigned = projects.data?.find((project) => project.isUnassigned);
  const unassignedRead = useProjectsBySlugs(
    projects.data && !walkedUnassigned ? [UNASSIGNED_SLUG] : [],
  );
  const unassigned =
    walkedUnassigned ?? unassignedRead.data?.find((project) => project.isUnassigned);
  const picker = useProjectPicker(t('projects.unassigned'));
  const hosts = useHostsSnapshot();
  // A boolean that flips once, so the settle re-renders this chip once and a
  // refetch that changes the rows never does.
  const { data: hostsReady } = useHosts({ select: () => true });

  // A remembered project the workspace no longer has is shown as Unassigned
  // rather than as an id, but only once the walk of every project has
  // answered whole: one that stopped short knows nothing of a project past it,
  // and the pick is kept, named by its own read. The send leaves out only what
  // the chip drops (`useProjectGoneSnapshot`), so the two never disagree.
  const whole = useProjectsStoppedShort() === null;
  const gone =
    field.value !== null &&
    projects.data !== undefined &&
    whole &&
    !projects.data.some((project) => project.id === field.value);
  const value = field.value !== null && !gone ? field.value : (unassigned?.id ?? null);

  const picked = useProject(value ?? undefined);
  const named = useProject(created ?? search.project);
  // The walk, with the projects read by id: a pick past the walk still fills.
  const known = projects.data && [
    ...[picked.data, named.data].flatMap((project) =>
      project && !projects.data?.some((row) => row.id === project.id) ? [project] : [],
    ),
    ...projects.data,
  ];
  // The pick, then Unassigned while nothing is typed, then the answer, each once.
  const offered = [
    ...(picked.data ? [picked.data] : []),
    ...(unassigned && !picker.query ? [unassigned] : []),
    ...picker.items,
  ].filter((project, index, all) => all.findIndex((row) => row.id === project.id) === index);
  // Unassigned failing to load would leave the chip with nothing picked: it is said, with Retry.
  const unassignedFailure = unassignedRead.data === undefined ? unassignedRead.error : null;
  // So would the chip's project or the address's, read by id past the walk: the draft still files
  // under the one, and the other would go unpicked. Either is said, with Retry, and waited for.
  const pickedFailure = value !== null && picked.data === undefined ? picked.error : null;
  const namedId = created ?? search.project;
  const namedFailure = namedId !== undefined && named.data === undefined ? named.error : null;
  const failure =
    projects.error ?? unassignedFailure ?? pickedFailure ?? namedFailure ?? picker.failed;
  const reading =
    (value !== null && picked.data === undefined && picked.isPending) ||
    (namedId !== undefined && named.data === undefined && named.isPending);

  /** File the draft under the project and offer the chips `fields` of its defaults. */
  function apply(next: ProjectEntity, fields: readonly ProjectFilled[]) {
    field.onChange(next.id);
    // A folder session only files itself under the project: it clones none of
    // its repositories, and its host and agent are already the folder's.
    if (getValues('where') === 'folder') return;
    const prefill = onlyFields(
      projectPrefill(
        next,
        (hosts() ?? []).map((host) => host.id),
      ),
      fields,
    );
    if (prefill.hostId !== undefined) setValue('hostId', prefill.hostId);
    if (prefill.scope !== undefined) {
      setValue('scope', prefill.scope);
      setValue('scopeChosen', false);
    }
    if (prefill.agent !== undefined) setValue('agent', prefill.agent);
    if (prefill.model !== undefined) setValue('model', prefill.model);
  }

  /** A project picked on the screen or named by the address: all its defaults. */
  const pick = (next: ProjectEntity) => apply(next, PROJECT_FILLED);

  // The sidebar's "New session here" names the project in the address; the
  // dialog names the one it made. Either is picked once the lists can.
  useSearchPick(created ?? search.project, known, hostsReady === true, pick);

  // With neither, the project the chip starts on — remembered, or Unassigned —
  // fills only the chips the last visit left empty: the last choice wins over
  // the project's default, so a visit opens on what was picked last.
  useLandingPick(value, known, hostsReady === true, Boolean(search.project), (next) =>
    apply(next, fillable),
  );

  return (
    <ProjectSelect
      projects={toProjectOptions(offered, {
        noRepositories: t('sessions.new.project.noRepositories'),
        unassigned: t('projects.unassigned'),
      })}
      value={value}
      onValueChange={(id) => {
        const next = offered.find((candidate) => candidate.id === id);
        if (next) pick(next);
      }}
      onNewProject={() =>
        dialogs.open({ kind: 'project', onSaved: (project) => setCreated(project.id) })
      }
      loading={projects.isPending || reading || picker.loading}
      search={{
        onQueryChange: picker.search,
        more: picker.more > 0 ? t('common.projectPicker.more', { count: picker.more }) : undefined,
      }}
      failure={
        failure ? (
          <>
            {resolveError(failure, t('sessions.new.project.failed')).message}
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                if (projects.isError) void projects.refetch();
                if (unassignedFailure) void unassignedRead.refetch();
                if (pickedFailure) void picked.refetch();
                if (namedFailure) void named.refetch();
                if (picker.failed) picker.retry();
              }}
            >
              {t('common.retry')}
            </Button>
          </>
        ) : undefined
      }
      variant="tab"
    />
  );
}
