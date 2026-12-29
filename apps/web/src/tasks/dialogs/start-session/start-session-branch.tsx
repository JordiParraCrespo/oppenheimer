import type { StartRepository } from '@oppenheimer/frontend-consumer';
import { useRepositoryBranchesFor } from '@oppenheimer/frontend-consumer/react';
import { BranchSelect, toBranchOptions } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';

/**
 * Start session's branch chip, New session's: the branch the worktree starts
 * from, over the picked repository's branches, on its base branch until one is
 * picked. Its read is the one New session's chip makes for that repository.
 */
export function StartSessionBranch({
  repository,
  value,
  onValueChange,
}: {
  repository: StartRepository;
  /** The branch picked; null is the repository's base branch. */
  value: string | null;
  onValueChange: (branch: string) => void;
}) {
  const { t } = useTranslation();
  const branches = useRepositoryBranchesFor([
    { installationId: repository.installationId, githubRepoId: repository.githubRepoId },
  ]);

  return (
    <BranchSelect
      branches={toBranchOptions(branches.byRepository.get(repository.githubRepoId) ?? [], {
        default: t('common.launch.branch.default'),
      })}
      value={value ?? repository.baseBranch}
      onValueChange={onValueChange}
      loading={branches.isPending}
      failed={branches.error !== null}
      onRetry={branches.retry}
      onQueryChange={(query) => branches.searchBranches(repository.githubRepoId, query)}
      more={branches.more.get(repository.githubRepoId)}
      variant="tab"
    />
  );
}
