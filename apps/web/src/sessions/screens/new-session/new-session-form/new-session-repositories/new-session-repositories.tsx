import type { RepositoryScope } from '@oppenheimer/design-system-web';
import { parseRepositoryKey, pickOverCarried } from '@oppenheimer/frontend-consumer';
import {
  useInstallationRepositoriesFor,
  useInstallations,
  useRefreshInstallations,
  useRepositoryBranchesFor,
  useStartInstallation,
} from '@oppenheimer/frontend-consumer/react';
import { useErrorMessage } from '@oppenheimer/frontend-core/react';
import { ErrorAlert, useManageRepositoryAccess } from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useController } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toRepositoryOptions } from '../../../../lib/session-options';
import { useNewSessionDraft } from '../hooks/use-new-session-form';
import { RepositoryBranchSelect } from './repository-branch-select';

/**
 * The repository chip, bound to the draft's scope. Branches are read only for
 * picked repositories: the API answers them live from GitHub, so a call per
 * row of an unopened picker spends rate limit on nothing. "Manage repository
 * access" is a mutation, not a link, because its install URL carries a state
 * minted on click (`useManageRepositoryAccess`).
 *
 * What the screen opens on (the last session's repositories, or a project's
 * default) is carried, not chosen: the first repository picked over it takes
 * its place (`pickOverCarried`). Once this chip has written the selection
 * (`scopeChosen`), picks add up; a project picked after makes it carried again.
 */
export function NewSessionRepositories() {
  const { t } = useTranslation();
  const { control, getValues, setValue } = useNewSessionDraft();
  const { field } = useController({ control, name: 'scope' });

  function onValueChange(next: RepositoryScope[]) {
    field.onChange(getValues('scopeChosen') ? next : pickOverCarried(field.value, next));
    setValue('scopeChosen', true);
  }

  const resolveError = useErrorMessage();
  const installations = useInstallations();
  const manageAccess = useManageRepositoryAccess(useStartInstallation(), useRefreshInstallations());
  const picked = field.value.flatMap((scope) => {
    const ref = parseRepositoryKey(scope.id);
    return ref ? [ref] : [];
  });
  const repositories = useInstallationRepositoriesFor(
    (installations.data ?? []).map((installation) => installation.id),
    picked,
  );
  const branches = useRepositoryBranchesFor(picked);
  const [pane, setPane] = useState<number | null>(null);

  return (
    <>
      <RepositoryBranchSelect
        repositories={toRepositoryOptions(repositories.repositories, branches.byRepository, {
          archived: t('sessions.new.repository.archived'),
        })}
        value={field.value}
        onValueChange={onValueChange}
        onManage={manageAccess.onManage}
        loading={installations.isPending || repositories.isPending || manageAccess.isPending}
        branchesLoading={branches.isPending}
        onQueryChange={repositories.search}
        onBranchQueryChange={(id, query) => {
          const ref = id ? parseRepositoryKey(id) : null;
          setPane(ref?.githubRepoId ?? null);
          branches.searchBranches(ref?.githubRepoId ?? null, query);
        }}
        more={repositories.more}
        branchesMore={pane === null ? 0 : (branches.more.get(pane) ?? 0)}
        onRetry={installations.error ? () => void installations.refetch() : repositories.retry}
        failure={
          (installations.error ?? repositories.error)
            ? resolveError(
                installations.error ?? repositories.error,
                t('sessions.new.repository.failed'),
              ).message
            : undefined
        }
        variant="tab"
      />
      <ErrorAlert
        className="basis-full"
        error={manageAccess.error}
        fallback={t('common.repositoryAccess.failed')}
        onDismiss={manageAccess.dismiss}
      />
    </>
  );
}
