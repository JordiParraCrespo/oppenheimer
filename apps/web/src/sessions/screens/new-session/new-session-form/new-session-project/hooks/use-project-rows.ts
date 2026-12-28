import {
  useProject,
  useProjectPicker,
  useProjects,
  useProjectsBySlugs,
  useProjectsStoppedShort,
} from '@oppenheimer/frontend-consumer/react';
import { UNASSIGNED_SLUG } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { knownProjects, offeredProjects } from '../lib/project-rows';

/**
 * What the project chip shows: the project it holds for the draft's `chosen`
 * (`value`), the rows it offers, and whether the reads behind them are on
 * their way or failed.
 *
 * The rows are the API's answer to what is typed (the first matches, and how
 * many more there are), the picked project and Unassigned beside them: the
 * picked one is read by its id, so a pick past the first matches still reads
 * by name. `known` is where the project the draft holds, or the one `namedId`
 * names, is looked up to fill from it.
 */
export function useProjectRows(chosen: string | null, namedId: string | undefined) {
  const { t } = useTranslation();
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

  // A remembered project the workspace no longer has is shown as Unassigned
  // rather than as an id, but only once the walk of every project has
  // answered whole: one that stopped short knows nothing of a project past it,
  // and the pick is kept, named by its own read. The send leaves out only what
  // the chip drops (`useProjectGoneSnapshot`), so the two never disagree.
  const whole = useProjectsStoppedShort() === null;
  const gone =
    chosen !== null &&
    projects.data !== undefined &&
    whole &&
    !projects.data.some((project) => project.id === chosen);
  const value = chosen !== null && !gone ? chosen : (unassigned?.id ?? null);

  const picked = useProject(value ?? undefined);
  const named = useProject(namedId);

  // Unassigned failing to load would leave the chip with nothing picked: it is said, with Retry.
  const unassignedFailure = unassignedRead.data === undefined ? unassignedRead.error : null;
  // So would the chip's project or the address's, read by id past the walk: the draft still files
  // under the one, and the other would go unpicked. Either is said, with Retry, and waited for.
  const pickedFailure = value !== null && picked.data === undefined ? picked.error : null;
  const namedFailure = namedId !== undefined && named.data === undefined ? named.error : null;
  const reading =
    (value !== null && picked.data === undefined && picked.isPending) ||
    (namedId !== undefined && named.data === undefined && named.isPending);

  /** Asks again for every read that failed. */
  function retry() {
    if (projects.isError) void projects.refetch();
    if (unassignedFailure) void unassignedRead.refetch();
    if (pickedFailure) void picked.refetch();
    if (namedFailure) void named.refetch();
    if (picker.failed) picker.retry();
  }

  return {
    value,
    known: knownProjects(projects.data, [picked.data, named.data]),
    offered: offeredProjects(picked.data, unassigned, picker),
    loading: projects.isPending || reading || picker.loading,
    failure: projects.error ?? unassignedFailure ?? pickedFailure ?? namedFailure ?? picker.failed,
    retry,
    search: picker.search,
    more: picker.more,
  };
}
