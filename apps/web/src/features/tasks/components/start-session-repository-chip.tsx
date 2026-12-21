import { ChipSelect } from '@oppenheimer/design-system-web';
import { Folder } from '@oppenheimer/design-system-web/icons';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  NO_REPOSITORY,
  type RepositoriesStatus,
  repositoryChipOptions,
  type StartRepository,
} from '../lib/start-session';

/**
 * The launch form's Repository chip. It holds the half-typed search itself, so a
 * keystroke redraws this chip and not the form around it: the rows it keeps are
 * narrowed here, and the words go on to the API through `onSearch`.
 */
export function StartSessionRepositoryChip({
  value,
  onPick,
  repositories,
  status,
  hostRuns,
  more,
  onSearch,
  onManage,
}: {
  value: string | null;
  onPick: (key: string | null) => void;
  repositories: readonly StartRepository[];
  status: RepositoriesStatus;
  /** Whether the place runs on a host, where the session may open with no repository. */
  hostRuns: boolean;
  /** How many reachable repositories the page left out. */
  more?: number;
  onSearch?: (query: string) => void;
  onManage?: () => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  return (
    <ChipSelect
      value={value ?? NO_REPOSITORY}
      onValueChange={(next) => onPick(next === NO_REPOSITORY ? null : next)}
      options={repositoryChipOptions({ repositories, term: query, status, hostRuns, t })}
      onQueryChange={(next) => {
        setQuery(next);
        onSearch?.(next);
      }}
      more={more ? t('common.repositoryPicker.more', { count: more }) : undefined}
      icon={<Folder />}
      variant="tab"
      aria-label={t('tasks.start.repository')}
      placeholder={t('tasks.start.repositoryPlaceholder')}
      searchPlaceholder={t('tasks.start.repositorySearch')}
      emptyText={t('tasks.start.noRepositories')}
      action={
        onManage ? { label: t('common.repositoryAccess.manage'), onSelect: onManage } : undefined
      }
    />
  );
}
