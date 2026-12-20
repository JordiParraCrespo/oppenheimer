import {
  ChipSelect,
  type ChipSelectOption,
  type ChipSelectTriggerVariant,
} from '@oppenheimer/design-system-web';
import { GitBranch, RotateCw } from '@oppenheimer/design-system-web/icons';
import { useTranslation } from 'react-i18next';

/**
 * The branch chip, which the artboard shows **only while exactly one
 * repository is selected**.
 *
 * That condition is the whole reason this is a separate component from the
 * repository picker's own branch pane: with two repositories checked out there
 * are two base branches, and a single chip reading one of them would be a
 * sentence that is not true. The section above decides when to render it; this
 * file only knows how a branch reads.
 */
export function BranchSelect({
  branches,
  value,
  onValueChange,
  loading,
  failed,
  onRetry,
  onQueryChange,
  more,
  disabled,
  variant,
}: {
  branches: ChipSelectOption[];
  value: string | null;
  onValueChange: (value: string) => void;
  loading?: boolean;
  /** The branches could not be read: the popup says so, with a row that asks again. */
  failed?: boolean;
  onRetry?: () => void;
  /** Hands the typed search to the caller, for branches the API pages and searches. */
  onQueryChange?: (query: string) => void;
  /** How many branches the caller's page left out; said under the rows. */
  more?: number;
  disabled?: boolean;
  variant?: ChipSelectTriggerVariant;
}) {
  const { t } = useTranslation();
  // The branch picked stays named when the page the API answered does not hold it.
  const options =
    value && !failed && !branches.some((branch) => branch.value === value)
      ? [{ value, label: value }, ...branches]
      : branches;

  return (
    <ChipSelect
      value={value ?? ''}
      onValueChange={onValueChange}
      options={options}
      onQueryChange={onQueryChange}
      more={more ? t('common.repositoryPicker.branchesMore', { count: more }) : undefined}
      icon={<GitBranch />}
      loading={loading}
      loadingText={t('common.launch.branch.loading')}
      disabled={disabled}
      variant={variant}
      aria-label={t('common.launch.branch.label')}
      placeholder={t('common.launch.branch.placeholder')}
      searchPlaceholder={t('common.launch.branch.search')}
      emptyText={t(failed ? 'common.launch.branch.failed' : 'common.launch.branch.empty')}
      action={
        failed && onRetry
          ? { label: t('common.retry'), icon: <RotateCw />, onSelect: onRetry }
          : undefined
      }
    />
  );
}
