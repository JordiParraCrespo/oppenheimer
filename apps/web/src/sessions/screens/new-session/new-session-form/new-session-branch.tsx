import { parseRepositoryKey } from '@oppenheimer/frontend-consumer';
import { useRepositoryBranchesFor } from '@oppenheimer/frontend-consumer/react';
import { BranchSelect, toBranchOptions } from '@oppenheimer/frontend-web';
import { useController } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNewSessionDraft } from './hooks/use-new-session-form';

/**
 * The lone branch chip, bound to the draft's scope.
 *
 * It tells the truth only while exactly one repository is selected; with two
 * there are two base branches and one chip cannot say so, so it draws nothing.
 * Its branch read is the same query the repository picker already made for
 * that row, so it costs no second request; a search asks the API for the
 * branches past that first page.
 */
export function NewSessionBranch() {
  const { t } = useTranslation();
  const { control, setValue } = useNewSessionDraft();
  const { field } = useController({ control, name: 'scope' });

  const only = field.value.length === 1 ? field.value[0] : undefined;
  const ref = only ? parseRepositoryKey(only.id) : null;
  const branches = useRepositoryBranchesFor(ref ? [ref] : []);

  if (!only) return null;

  return (
    <BranchSelect
      branches={toBranchOptions(ref ? (branches.byRepository.get(ref.githubRepoId) ?? []) : [], {
        default: t('common.launch.branch.default'),
      })}
      value={only.branch}
      onValueChange={(branch) => {
        field.onChange([{ id: only.id, branch }]);
        // A branch chosen for the carried repository chooses the repository too.
        setValue('scopeChosen', true);
      }}
      loading={branches.isPending}
      failed={branches.error !== null}
      onRetry={branches.retry}
      onQueryChange={(query) => branches.searchBranches(ref?.githubRepoId ?? null, query)}
      more={ref ? branches.more.get(ref.githubRepoId) : undefined}
      variant="tab"
    />
  );
}
