import { ChipSelect } from '@oppenheimer/design-system-web';
import { Folder } from '@oppenheimer/design-system-web/icons';
import type { StartRepository, StartSessionValues } from '@oppenheimer/frontend-consumer';
import { useState } from 'react';
import { type Control, type UseFormSetValue, useController } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { NO_REPOSITORY, type RepositoriesStatus, repositoryChipOptions } from './lib/start-session';

/** The repositories the chip offers, and what it asks of whoever reads them. */
export interface RepositoryChoices {
  /** The project's repositories, then every other one the workspace's installations reach. */
  repositories: readonly StartRepository[];
  /** Whether the rest are still being read, or a read failed (`repositoriesStatusOf`). */
  repositoriesStatus: RepositoriesStatus;
  /** How many reachable repositories the page left out. */
  repositoriesMore?: number;
  /** The typed repository search, for the API to answer. */
  onRepositoriesSearch?: (query: string) => void;
  /** The repository picked, so one found by a search stays read once the search moves on. */
  onRepositoryPicked?: (key: string | null) => void;
  /** Opens GitHub to grant the app more repositories; absent on a deployment with no app. */
  onManageRepositories?: () => void;
}

/**
 * The repository chip, bound to the form, with its own search: a keystroke in
 * it narrows the rows here and asks the API for more. A pick drops the
 * branch, which belongs to one repository.
 */
export function StartSessionRepository({
  control,
  setValue,
  hostRuns,
  repositories,
  repositoriesStatus,
  repositoriesMore,
  onRepositoriesSearch,
  onRepositoryPicked,
  onManageRepositories,
}: RepositoryChoices & {
  control: Control<StartSessionValues>;
  setValue: UseFormSetValue<StartSessionValues>;
  /** The host runs the session, so it may start with no repository. */
  hostRuns: boolean;
}) {
  const { t } = useTranslation();
  const { field } = useController({ control, name: 'repository' });
  const [query, setQuery] = useState('');

  return (
    <ChipSelect
      value={field.value ?? NO_REPOSITORY}
      onValueChange={(value) => {
        const key = value === NO_REPOSITORY ? null : value;
        field.onChange(key);
        onRepositoryPicked?.(key);
        setValue('branch', null);
      }}
      options={repositoryChipOptions({
        repositories,
        term: query,
        status: repositoriesStatus,
        hostRuns,
        t,
      })}
      onQueryChange={(next) => {
        setQuery(next);
        onRepositoriesSearch?.(next);
      }}
      more={
        repositoriesMore
          ? t('common.repositoryPicker.more', { count: repositoriesMore })
          : undefined
      }
      icon={<Folder />}
      variant="tab"
      aria-label={t('tasks.start.repository')}
      placeholder={t('tasks.start.repositoryPlaceholder')}
      searchPlaceholder={t('tasks.start.repositorySearch')}
      emptyText={t('tasks.start.noRepositories')}
      action={
        onManageRepositories
          ? { label: t('common.repositoryAccess.manage'), onSelect: onManageRepositories }
          : undefined
      }
    />
  );
}
