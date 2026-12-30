'use client';

import { ArrowUpRightIcon, SearchIcon, XIcon } from 'lucide-react';
import * as React from 'react';

import { SelectFailed } from '../internal/select-failed';
import { cn } from '../lib/utils';
import { BrandGlyph } from './brand-glyph';
import {
  ChipSelectActionRow,
  ChipSelectCombobox,
  ChipSelectEmpty,
  ChipSelectList,
  ChipSelectItem,
  ChipSelectPopup,
  ChipSelectSearch,
} from './chip-select';
import { IconButton } from './icon-button';
import { Popover, PopoverTrigger } from './popover';

type RepositoryAddOption = {
  id: string;
  /** As GitHub names it ("acme/xrp-mobile"). */
  name: string;
  /** A muted second line: the language, when it was pushed. */
  description?: React.ReactNode;
};

const defaultEmptyText = (query: string): React.ReactNode =>
  query ? `No repository matches “${query}”` : 'Every repository is added';

/**
 * RepositoryAddField — the project dialog's Repositories field: a field reading
 * "Add a repository…" that opens the scope chips' pane (search, one row per
 * repository the App can see and the project lacks, the GitHub mark before its
 * name in the rows' own type, as the repository chip's), over a 14px card with
 * one row per added repository and an X to take it out. What each repository
 * does in a new session is the Defaults fold's, in `RepositoryRowList`.
 *
 * Ids in, ids out: the caller owns `value` (the ids added, in order) and the
 * label and hint around it. The pane is `ChipSelect`'s parts, as the branch
 * pill's is, so the two repository controls share one picker. `onManage` adds
 * the pinned foot row the repository chip has, "Manage repository access"
 * with the GitHub mark; absent, there is no App to manage and no row.
 *
 * ```tsx
 * <RepositoryAddField
 *   repositories={[{ id: 'xrp-mobile', name: 'acme/xrp-mobile', description: 'TypeScript · pushed 3h ago' }]}
 *   value={ids}
 *   onValueChange={setIds}
 * />
 * ```
 */
function RepositoryAddField({
  repositories,
  value,
  onValueChange,
  placeholder = 'Add a repository…',
  emptyText: emptyTextProp,
  removeLabel: removeLabelProp,
  onManage,
  manageLabel = 'Manage repository access',
  onQueryChange,
  more,
  failed,
  className,
  ...props
}: Omit<React.ComponentProps<'div'>, 'onChange'> & {
  repositories: RepositoryAddOption[];
  value: string[];
  onValueChange: (value: string[]) => void;
  placeholder?: string;
  emptyText?: (query: string) => React.ReactNode;
  removeLabel?: (name: string) => string;
  /** Opens the App's install page; absent when the deployment has no App. */
  onManage?: () => void;
  manageLabel?: string;
  /**
   * Hands the search to the caller as it is typed, for a list the API pages;
   * the pane still narrows what it holds until the answer arrives.
   */
  onQueryChange?: (query: string) => void;
  /** What the caller's page left out ("120 more: type to narrow"), under the rows. */
  more?: React.ReactNode;
  /** The caller's read failed: what failed and the way to try again, under the rows. */
  failed?: React.ReactNode;
}) {
  // Not a default parameter: the React Compiler skips a function-valued one.
  const emptyText = emptyTextProp ?? defaultEmptyText;
  const removeLabel = removeLabelProp ?? ((name: string) => `Remove ${name}`);
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const term = query.trim().toLowerCase();
  const byId = new Map(repositories.map((repo) => [repo.id, repo]));
  const added = value.flatMap((id) => {
    const repo = byId.get(id);
    return repo ? [repo] : [];
  });
  function changeQuery(next: string) {
    setQuery(next);
    onQueryChange?.(next);
  }
  const options = repositories.filter(
    (repo) => !value.includes(repo.id) && (term ? repo.name.toLowerCase().includes(term) : true),
  );

  return (
    <div data-slot="repository-add-field" className={cn('flex flex-col gap-2.5', className)} {...props}>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next && query !== '') {
            setQuery('');
            onQueryChange?.('');
          }
        }}
      >
        <PopoverTrigger
          render={
            <button
              type="button"
              aria-label={placeholder}
              aria-haspopup="listbox"
              data-slot="repository-add-trigger"
              className="flex h-(--control-h-md) w-full items-center gap-2 rounded-sm border border-field-border bg-field px-3 text-left text-operate text-field-placeholder outline-none transition-[border-color,box-shadow] duration-fast ease-standard hover:border-border-strong data-popup-open:border-primary data-popup-open:ring-3 data-popup-open:ring-ring focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-ring"
            />
          }
        >
          <SearchIcon className="size-3.5 shrink-0 text-fg-subtle" aria-hidden />
          {placeholder}
        </PopoverTrigger>
        <ChipSelectPopup width={320} side="bottom" align="start">
          <ChipSelectCombobox query={query} onQueryChange={changeQuery}>
          <ChipSelectSearch
            placeholder={placeholder}
            aria-label={placeholder}
          />
          <ChipSelectList aria-label={placeholder} className="max-h-[220px]">
            {options.length > 0 ? (
              options.map((repo) => (
                <ChipSelectItem
                  key={repo.id}
                  leading={<BrandGlyph name="github" className="size-[15px] opacity-70" />}
                  description={repo.description}
                  onClick={() => {
                    onValueChange([...value, repo.id]);
                    changeQuery('');
                  }}
                >
                  {repo.name}
                </ChipSelectItem>
              ))
            ) : (
              <ChipSelectEmpty>{emptyText(query)}</ChipSelectEmpty>
            )}
            {more && options.length > 0 ? <ChipSelectEmpty>{more}</ChipSelectEmpty> : null}
          </ChipSelectList>
          {failed ? <SelectFailed>{failed}</SelectFailed> : null}
          </ChipSelectCombobox>
          {onManage ? (
            <ChipSelectActionRow
              action={{
                label: manageLabel,
                icon: <BrandGlyph name="github" size={15} />,
                trailing: <ArrowUpRightIcon />,
                onSelect: onManage,
              }}
              onClose={() => setOpen(false)}
            />
          ) : null}
        </ChipSelectPopup>
      </Popover>

      {added.length > 0 ? (
        <ul
          data-slot="repository-add-rows"
          className="m-0 flex list-none flex-col rounded-md border border-border-subtle p-0"
        >
          {added.map((repo) => (
            <li
              key={repo.id}
              className="flex min-h-10 items-center gap-2.5 border-t border-border-subtle pr-1.5 pl-3 first:border-t-0"
            >
              <BrandGlyph name="github" className="size-[15px] shrink-0 opacity-70" />
              <span className="min-w-0 flex-1 truncate text-[13px] text-fg" title={repo.name}>
                {repo.name}
              </span>
              <IconButton
                size="sm"
                aria-label={removeLabel(repo.name)}
                onClick={() => onValueChange(value.filter((id) => id !== repo.id))}
                className="shrink-0 text-fg-subtle"
              >
                <XIcon />
              </IconButton>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export { RepositoryAddField };
export type { RepositoryAddOption };
