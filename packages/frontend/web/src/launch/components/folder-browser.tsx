import {
  Button,
  ChipSelectCombobox,
  ChipSelectEmpty,
  ChipSelectItem,
  ChipSelectList,
  ChipSelectSearch,
  IconButton,
} from '@oppenheimer/design-system-web';
import {
  ChevronLeft,
  CircleAlert,
  Folder,
  History,
  LoaderCircle,
  RotateCw,
} from '@oppenheimer/design-system-web/icons';
import { folderInput, leafOf, shortenPath } from '@oppenheimer/shared/sessions';
import type { TFunction } from 'i18next';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { compactAge } from '../../i18n';
import { type FolderView, folderView } from '../lib/folder-browse';
import type { FolderEntry, FolderListing, FolderSearchResult } from '../lib/folder-listing';
import { FolderRow } from './folder-row';

/** Why the folder listed has no rows. */
function emptyTextOf(t: TFunction, view: FolderView, host: string): string {
  if (view.empty === 'missing') {
    return t('common.launch.folder.emptyMissing', { dir: view.dir, host });
  }
  if (view.empty === 'filtered') {
    return t('common.launch.folder.emptyFiltered', { dir: view.dir, fragment: view.fragment });
  }
  return t('common.launch.folder.emptyNone');
}

/** What opening the folder does, beside Use. */
function footNoteOf(t: TFunction, target: FolderView['target']): string {
  if (!target) return t('common.launch.folder.footMissing');
  if (target.branch) return t('common.launch.folder.footRepository', { branch: target.branch });
  return t('common.launch.folder.footFolder');
}

/** The folders of the one listed, or the line that says why there are none. */
function ListedFolders({
  failure,
  empty,
  rows,
  onOpen,
}: {
  failure?: string;
  empty: string | null;
  rows: readonly FolderEntry[];
  onOpen: (path: string) => void;
}) {
  if (failure) return <ChipSelectEmpty role="alert">{failure}</ChipSelectEmpty>;
  if (empty !== null) return <ChipSelectEmpty>{empty}</ChipSelectEmpty>;
  return rows.map((entry) => (
    <FolderRow
      key={entry.path}
      path={entry.path}
      branch={entry.branch}
      onOpen={() => onOpen(entry.path)}
    >
      {entry.name}
    </FolderRow>
  ));
}

/**
 * The body of the folder chip's popup: a path field, the recent folders at
 * the start, the crumbs and the way up, the folders of the one listed, the
 * folders further down whose name holds a bare name typed, and **Use** with a
 * line saying what opening it does. Typing a path that ends in `/` lists it;
 * anything after the last `/` narrows the list to names that hold it.
 *
 * Props in, a path out: the section above reads the host's listing and holds
 * what is typed. Use is on only for a folder the host said exists.
 */
export function FolderBrowser({
  input,
  onInputChange,
  hostName,
  home,
  listing,
  missing,
  loading,
  failure,
  search,
  searching = false,
  searchFailure,
  onRetrySearch,
  now,
  onUse,
}: {
  input: string;
  onInputChange: (input: string) => void;
  hostName: string;
  /** The host's home, once any listing has said it. */
  home: string | null;
  listing: FolderListing | undefined;
  /** The host said the folder typed does not exist, or is a file. */
  missing: boolean;
  loading: boolean;
  /** Why the host could not list it (offline, an old runner, no answer). */
  failure?: string;
  /** What the host found under home for the bare name typed, once it answered. */
  search?: FolderSearchResult;
  /** A search for what is typed is on its way. */
  searching?: boolean;
  /** Why the host could not search, said where the results would be. */
  searchFailure?: string;
  /** Ask the host to search again, after a failure. */
  onRetrySearch?: () => void;
  now: number;
  /** An absolute path on the host. */
  onUse: (path: string) => void;
}) {
  const { t } = useTranslation();
  const [hops, setHops] = useState(0);
  const view = folderView({ input, home, listing, missing });
  const recent = view.showRecent && !failure ? (listing?.recent ?? []) : [];
  const shown = (path: string) => shortenPath(path, home);
  const listed = new Set(view.rows.map((entry) => entry.path));
  const found = failure ? [] : (search?.entries ?? []).filter((entry) => !listed.has(entry.path));
  const pending = searching && !failure && found.length === 0;
  const failed = Boolean(searchFailure) && !failure;
  // The search covers the listed folder too: while it has something to say,
  // the listing's own "nothing here" would be a second answer to one question.
  const emptyShown =
    view.empty !== null && !(view.empty === 'filtered' && (found.length > 0 || pending || failed));

  /** Moves to another folder, as against typing towards one. */
  function open(path: string) {
    setHops((count) => count + 1);
    onInputChange(path);
  }

  /** Opens a folder the host named, in the field's own words (`~/code`). */
  function openShown(path: string) {
    open(folderInput(shown(path)));
  }

  // What the search under home says, below the listing.
  let further: ReactNode = null;
  if (found.length > 0) {
    further = (
      <div
        className="mt-1 flex flex-col border-t border-border-subtle pt-1"
        data-slot="folder-search"
      >
        <span className="px-2.5 pt-1.5 pb-1 text-micro font-medium text-fg-subtle uppercase">
          {t('common.launch.folder.searchHeading')}
        </span>
        {found.map((entry) => (
          <FolderRow
            key={entry.path}
            path={entry.path}
            branch={entry.branch}
            mono
            onOpen={() => openShown(entry.path)}
          >
            {shown(entry.path)}
          </FolderRow>
        ))}
        {search?.truncated ? (
          <span className="px-2.5 py-1.5 text-micro text-fg-subtle">
            {t('common.launch.folder.searchTruncated')}
          </span>
        ) : null}
      </div>
    );
  } else if (failed) {
    further = (
      <div
        role="alert"
        className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-fg-muted"
        data-slot="folder-search"
      >
        <CircleAlert className="size-3.5 shrink-0 text-fg-subtle" />
        <span className="min-w-0 flex-1">{searchFailure}</span>
        {onRetrySearch ? (
          <IconButton
            size="sm"
            aria-label={t('common.retry')}
            title={t('common.retry')}
            onClick={onRetrySearch}
          >
            <RotateCw />
          </IconButton>
        ) : null}
      </div>
    );
  } else if (pending) {
    further = (
      <div
        className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-fg-subtle"
        data-slot="folder-search"
      >
        <LoaderCircle className="size-3.5 shrink-0 motion-safe:animate-spin" />
        {t('common.launch.folder.searching')}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-col" data-slot="folder-browser">
      {/* The path is the query: ↑ ↓ walk the folders under it, and Enter opens
          the one lit, or uses the folder typed when none is. Nothing is lit
          until the arrows ask, so typing a path and Enter always uses it. */}
      <ChipSelectCombobox
        // A folder opened (a row, a crumb, Up) lists other rows: the light
        // goes out with the old ones. Never what is typed.
        resetOn={hops}
        query={input}
        onQueryChange={onInputChange}
        autoHighlight={false}
        onEnterUnlit={() => {
          if (view.target) onUse(view.target.path);
        }}
      >
        <ChipSelectSearch
          icon={<Folder />}
          trailing={
            home ? (
              <span className="shrink-0 truncate text-micro text-fg-subtle">
                {t('common.launch.folder.homeHint', { home })}
              </span>
            ) : null
          }
          placeholder={t('common.launch.folder.inputPlaceholder')}
          aria-label={t('common.launch.folder.input')}
          spellCheck={false}
          className="font-mono text-xs"
        />

        <div className="flex items-center gap-1 px-1 py-0.5">
          {view.up !== null ? (
            <IconButton
              size="sm"
              aria-label={t('common.launch.folder.up')}
              title={t('common.launch.folder.up')}
              onClick={() => open(folderInput(view.up ?? '/'))}
            >
              <ChevronLeft />
            </IconButton>
          ) : null}
          <nav
            aria-label={t('common.launch.folder.crumbs')}
            className="flex min-w-0 flex-1 flex-wrap items-center gap-0.5 font-mono text-xs"
          >
            {view.crumbs.map((crumb, index) => (
              <span key={crumb.dir} className="flex items-center gap-0.5">
                {index > 0 && view.crumbs[index - 1]?.dir !== '/' ? (
                  <span className="text-fg-subtle">/</span>
                ) : null}
                <button
                  type="button"
                  aria-current={index === view.crumbs.length - 1 ? 'location' : undefined}
                  onClick={() => open(folderInput(crumb.dir))}
                  className="rounded-sm px-1 py-0.5 text-fg-muted outline-none hover:bg-hover-surface focus-visible:bg-hover-surface aria-[current=location]:text-fg"
                >
                  {crumb.name}
                </button>
              </span>
            ))}
          </nav>
        </div>

        <ChipSelectList
          aria-label={t('common.launch.folder.label')}
          loading={loading}
          loadingText={t('common.launch.folder.loading')}
          className="max-h-62"
        >
          {recent.length > 0 ? (
            <div className="mb-1 flex flex-col border-b border-border-subtle pb-1">
              <span className="px-2.5 pt-1.5 pb-1 text-micro font-medium text-fg-subtle uppercase">
                {t('common.launch.folder.recent', { host: hostName })}
              </span>
              {recent.map((folder) => {
                const age = compactAge(folder.lastUsedAt, now);
                return (
                  <ChipSelectItem
                    key={folder.path}
                    leading={<History />}
                    title={folder.path}
                    trailing={
                      <span className="figures shrink-0 font-mono text-micro text-fg-subtle">
                        {age
                          ? t(`common.relative.${age.unit}`, { count: age.count })
                          : t('common.relative.now')}
                      </span>
                    }
                    mono
                    onClick={() => onUse(folder.path)}
                  >
                    {shown(folder.path)}
                  </ChipSelectItem>
                );
              })}
            </div>
          ) : null}

          <ListedFolders
            failure={failure}
            empty={emptyShown ? emptyTextOf(t, view, hostName) : null}
            rows={view.rows}
            onOpen={openShown}
          />

          {further}
        </ChipSelectList>
      </ChipSelectCombobox>

      <div className="-mx-1 -mb-1 mt-1 flex items-center gap-2.5 border-t border-border-subtle py-2 pr-2 pl-3">
        <span className="min-w-0 flex-1 text-xs text-fg-subtle">{footNoteOf(t, view.target)}</span>
        <Button
          variant="secondary"
          size="sm"
          disabled={!view.target}
          onClick={() => {
            if (view.target) onUse(view.target.path);
          }}
        >
          {view.target
            ? t('common.launch.folder.use', { name: leafOf(shown(view.target.path)) })
            : t('common.launch.folder.useNone')}
        </Button>
      </div>
    </div>
  );
}
