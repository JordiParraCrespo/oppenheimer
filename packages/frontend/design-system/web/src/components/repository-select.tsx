'use client';

import { ChevronRightIcon, FolderIcon } from 'lucide-react';
import * as React from 'react';

import { SelectFailed } from '../internal/select-failed';
import { selectedFirst } from '../internal/selected-first';
import { cn } from '../lib/utils';
import {
  ChipSelectActionRow,
  ChipSelectBack,
  ChipSelectCombobox,
  ChipSelectEmpty,
  ChipSelectItem,
  ChipSelectList,
  ChipSelectPopup,
  ChipSelectSearch,
  ChipSelectTrigger,
} from './chip-select';
import type { ChipSelectAction, ChipSelectTriggerVariant } from './chip-select';
import { Popover, PopoverTrigger } from './popover';

type RepositoryBranch = { value: string; label?: string };

type RepositoryOption = {
  id: string;
  /** Shown in the row and the chip ("xrp-mobile"). */
  name: string;
  /** The muted second line ("updated 3h ago"). */
  description?: string;
  /** Extra words the search matches on ("JordiParraCrespo"). */
  keywords?: string;
  branches: RepositoryBranch[];
  /** Falls back to the first branch. */
  defaultBranch?: string;
};

type RepositoryScope = { id: string; branch: string };

function defaultBranchOf(repo: RepositoryOption) {
  return repo.defaultBranch ?? repo.branches[0]?.value ?? 'main';
}

const defaultBranchPaneTitle = (name: string): React.ReactNode => `Branch for ${name}`;

/**
 * RepositorySelect — the repository chip on New session. A session can span
 * several repositories, so it multi-selects, and the chip reads the first plus
 * a count ("xrp-mobile +1").
 *
 * Each **selected** row grows a right-hand cell (134px, hairline left) with
 * its branch and a chevron; clicking it swaps the same 318px popup to that
 * repo's branch pane (back row, search, branches in the rows' own type), and
 * picking one returns to the repository list. The rows selected when the
 * popup opened lead the list, and the current branch leads its pane.
 *
 * Adding a repository lands it on its default branch; removing it forgets its
 * branch, so re-adding never resurrects a stale choice. A sibling branch chip
 * tells the truth only while exactly one repository is selected; the caller
 * decides whether to show one.
 *
 * ```tsx
 * <RepositorySelect
 *   repositories={repos}
 *   value={scope}            // [{ id: 'xrp-mobile', branch: 'main' }]
 *   onValueChange={setScope}
 *   action={{ label: 'Manage repository access', icon: <BrandGlyph name="github" />, href: installUrl }}
 * />
 * ```
 */
function RepositorySelect({
  repositories,
  value,
  onValueChange,
  icon,
  placeholder = 'Repository',
  searchPlaceholder = 'Search repositories…',
  branchSearchPlaceholder = 'Search branches…',
  emptyText = 'No repository matches.',
  branchEmptyText = 'No branch matches.',
  loading = false,
  loadingText = 'Loading…',
  branchesLoading = false,
  branchesLoadingText = 'Loading…',
  branchPaneTitle: branchPaneTitleProp,
  changeBranchLabel = 'Change branch',
  action,
  onQueryChange,
  onBranchQueryChange,
  more,
  branchesMore,
  failed,
  variant,
  disabled,
  className,
  'aria-label': ariaLabel = 'Repositories',
}: {
  repositories: RepositoryOption[];
  value: RepositoryScope[];
  onValueChange: (value: RepositoryScope[]) => void;
  icon?: React.ReactNode;
  placeholder?: React.ReactNode;
  searchPlaceholder?: string;
  branchSearchPlaceholder?: string;
  emptyText?: string;
  branchEmptyText?: string;
  /** The repositories are still being fetched: the chip stays live and says so. */
  loading?: boolean;
  loadingText?: string;
  /**
   * The branches are their own read, and a slower one — the API asks GitHub
   * live — so the pane that shows them has its own flag rather than borrowing
   * the repositories'.
   */
  branchesLoading?: boolean;
  branchesLoadingText?: string;
  branchPaneTitle?: (repoName: string) => React.ReactNode;
  changeBranchLabel?: string;
  action?: ChipSelectAction;
  /**
   * Hands the repository search to the caller as it is typed, for a list the
   * API pages: the caller answers with the rows that match, and the list still
   * narrows what it holds until they arrive.
   */
  onQueryChange?: (query: string) => void;
  /** The branch pane's search, with the repository whose pane it is; `null` when it closes. */
  onBranchQueryChange?: (repositoryId: string | null, query: string) => void;
  /** What the caller's page left out ("120 more: type to narrow"), under the rows. */
  more?: React.ReactNode;
  /** The same, for the branch pane that is open. */
  branchesMore?: React.ReactNode;
  /** The caller's read failed: what failed and the way to try again, under the rows. */
  failed?: React.ReactNode;
  variant?: ChipSelectTriggerVariant;
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
}) {
  // Not a default parameter: the React Compiler skips a function-valued one.
  const branchPaneTitle = branchPaneTitleProp ?? defaultBranchPaneTitle;
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [pane, setPane] = React.useState<string | null>(null);
  // What was selected when the popup opened leads the list. Taken once per
  // open rather than from `value`, so a row picked now stays where the
  // pointer is instead of jumping to the top under it.
  const [pinned, setPinned] = React.useState<string[]>([]);
  const term = query.trim().toLowerCase();

  const byId = new Map(repositories.map((repo) => [repo.id, repo]));
  const selectedIds = value.map((scope) => scope.id);
  const primary = value[0] ? byId.get(value[0].id) : undefined;
  const paneRepo = pane ? byId.get(pane) : undefined;

  const label = primary ? (
    <>
      {primary.name}
      {value.length > 1 ? (
        <span className="ml-1.5 text-fg-muted">+{value.length - 1}</span>
      ) : null}
    </>
  ) : null;

  const visibleRepos = selectedFirst(
    repositories.filter((repo) =>
      term
        ? `${repo.name} ${repo.description ?? ''} ${repo.keywords ?? ''}`.toLowerCase().includes(term)
        : true,
    ),
    pinned,
    (repo) => repo.id,
  );
  const paneBranch = value.find((scope) => scope.id === pane)?.branch;
  const visibleBranches = selectedFirst(
    (paneRepo?.branches ?? []).filter((branch) =>
      term ? (branch.label ?? branch.value).toLowerCase().includes(term) : true,
    ),
    paneBranch ? [paneBranch] : [],
    (branch) => branch.value,
  );

  function toggle(repo: RepositoryOption) {
    if (selectedIds.includes(repo.id)) {
      onValueChange(value.filter((scope) => scope.id !== repo.id));
    } else {
      onValueChange([...value, { id: repo.id, branch: defaultBranchOf(repo) }]);
    }
  }

  function changeQuery(next: string) {
    setQuery(next);
    if (pane) onBranchQueryChange?.(pane, next);
    else onQueryChange?.(next);
  }

  /** Opens a repository's branch pane, or with `null` goes back to the repositories. */
  function openPane(next: string | null) {
    if (query !== '' && !pane) onQueryChange?.('');
    setPane(next);
    setQuery('');
    onBranchQueryChange?.(next, '');
  }

  function chooseBranch(branch: string) {
    if (!pane) return;
    onValueChange(value.map((scope) => (scope.id === pane ? { ...scope, branch } : scope)));
    openPane(null);
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setPinned(selectedIds);
        if (!next) {
          if (pane) onBranchQueryChange?.(null, '');
          else if (query !== '') onQueryChange?.('');
          setQuery('');
          setPane(null);
        }
      }}
    >
      <PopoverTrigger
        render={
          <ChipSelectTrigger
            icon={icon ?? <FolderIcon />}
            open={open}
            variant={variant}
            placeholder={placeholder}
            aria-label={ariaLabel}
            disabled={disabled}
            className={className}
          >
            {label}
          </ChipSelectTrigger>
        }
      />
      <ChipSelectPopup width={318} maxHeight={264}>
        {paneRepo ? (
          <>
            <ChipSelectBack onClick={() => openPane(null)}>
              {branchPaneTitle(paneRepo.name)}
            </ChipSelectBack>
            <ChipSelectCombobox query={query} onQueryChange={changeQuery}>
            <ChipSelectSearch placeholder={branchSearchPlaceholder} aria-label={branchSearchPlaceholder} />
            <ChipSelectList
              aria-label={String(branchPaneTitle(paneRepo.name))}
              loading={branchesLoading}
              loadingText={branchesLoadingText}
              emptyText={branchEmptyText}
              empty={visibleBranches.length === 0}
            >
              {visibleBranches.map((branch) => (
                <ChipSelectItem
                  key={branch.value}
                  selected={paneBranch === branch.value}
                  onClick={() => chooseBranch(branch.value)}
                >
                  {branch.label ?? branch.value}
                </ChipSelectItem>
              ))}
              {branchesMore && visibleBranches.length ? (
                <ChipSelectEmpty>{branchesMore}</ChipSelectEmpty>
              ) : null}
            </ChipSelectList>
            </ChipSelectCombobox>
          </>
        ) : (
          <>
            <ChipSelectCombobox query={query} onQueryChange={changeQuery}>
            <ChipSelectSearch placeholder={searchPlaceholder} aria-label={searchPlaceholder} />
            <ChipSelectList
              aria-multiselectable
              aria-label={ariaLabel}
              loading={loading}
              loadingText={loadingText}
              emptyText={emptyText}
              empty={visibleRepos.length === 0}
            >
              {visibleRepos.map((repo) => {
                  const scope = value.find((item) => item.id === repo.id);
                  return (
                    <div
                      key={repo.id}
                      data-slot="repository-row"
                      data-selected={scope ? '' : undefined}
                      className="flex items-stretch overflow-hidden rounded-sm"
                    >
                      <ChipSelectItem
                        selected={Boolean(scope)}
                        description={repo.description}
                        className="min-w-0 flex-1"
                        onClick={() => toggle(repo)}
                      >
                        {repo.name}
                      </ChipSelectItem>
                      {scope ? (
                        <button
                          type="button"
                          aria-label={`${changeBranchLabel}: ${repo.name}`}
                          title={changeBranchLabel}
                          data-slot="repository-branch-cell"
                          onClick={() => openPane(repo.id)}
                          className={cn(
                            'flex w-[134px] shrink-0 items-center justify-between gap-1 border-l border-border-subtle px-2.5 text-[11px] tracking-[-0.004em] text-fg-subtle transition-colors duration-fast hover:bg-hover-surface hover:text-fg focus-visible:bg-hover-surface focus-visible:text-fg focus-visible:-outline-offset-2',
                          )}
                        >
                          <span className="min-w-0 truncate">{scope.branch}</span>
                          <ChevronRightIcon className="size-[11px] shrink-0 opacity-70" strokeWidth={2.2} />
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              {more && visibleRepos.length ? <ChipSelectEmpty>{more}</ChipSelectEmpty> : null}
            </ChipSelectList>
            {failed ? <SelectFailed>{failed}</SelectFailed> : null}
            </ChipSelectCombobox>
            {action ? (
              <ChipSelectActionRow action={action} onClose={() => setOpen(false)} />
            ) : null}
          </>
        )}
      </ChipSelectPopup>
    </Popover>
  );
}

export { RepositorySelect };
export type { RepositoryBranch, RepositoryOption, RepositoryScope };
