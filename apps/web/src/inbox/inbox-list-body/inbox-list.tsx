import {
  Button,
  cn,
  IconButton,
  InboxList as InboxRows,
  useIsMobile,
  useNow,
} from '@oppenheimer/design-system-web';
import { ListChecks, RotateCwIcon } from '@oppenheimer/design-system-web/icons';
import { useInboxPullsShown, useRefreshInbox } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, formatAge, SidebarSearchField } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { useInboxListing } from '../hooks/use-inbox-listing';
import { useInboxMarks } from '../hooks/use-inbox-marks';
import { useInboxRead } from '../hooks/use-inbox-read';
import { inboxCopy } from '../lib/inbox-copy';
import { facetCounts } from '../lib/inbox-filter';
import { useInboxHeadControl } from './hooks/use-inbox-head-control';
import { useInboxSelecting } from './hooks/use-inbox-selecting';
import { InboxColumnHead } from './inbox-column-head';
import { InboxFilterChips } from './inbox-filter-chips';
import { InboxFilterMenu } from './inbox-filter-menu';
import { InboxListEmpty } from './inbox-list-empty';
import { InboxRow } from './inbox-row';
import { InboxSelectionBar } from './inbox-selection-bar';
import { InboxSnoozedList } from './inbox-snoozed-list';
import { narrowedFacets, projectOptions } from './lib/inbox-narrowing';

/**
 * The Inbox's list column: its head with the unread count, Refresh and the
 * filter, the search, a mail row per item with its age (one minute tick for
 * the list), the done ones of this visit under Show done, and Snoozed with
 * when each comes back. Rows checked for a bulk action, or Select in the
 * head, swap the head for the selection's bar (`useInboxSelecting`). It reads the Inbox itself because it draws it; the
 * reading pane reads the same cache.
 */
export function InboxList() {
  const { t } = useTranslation();
  const now = useNow(60_000);
  const listing = useInboxListing(now);
  const { inbox, search, open, done } = listing;
  const read = useInboxRead();
  const marks = useInboxMarks();
  const reload = useRefreshInbox();
  const [pullsShown, setPullsShown] = useInboxPullsShown();
  const noneMatching = Boolean(search.dirty || search.query) && inbox.open.length > 0;
  // On a phone nothing is in the reading pane until an item is opened.
  const phone = useIsMobile();
  const control = useInboxHeadControl();
  const current = phone && search.item === null ? null : listing.current;
  const { selection, picked, selecting, ...select } = useInboxSelecting({ open, current, marks });
  const unread = inbox.open.filter((item) => !read.has(item.key) && item.key !== current?.key);
  const counts = facetCounts(inbox.open, search.filter);
  const clearFacet = {
    type: () => search.setType('all'),
    project: () => search.setProject(null),
  };
  const chips = narrowedFacets(search.filter, inbox.projects, t).map((facet) => ({
    ...facet,
    onClear: clearFacet[facet.key],
  }));
  const rows = [
    ...open.map((item) => ({ item, done: false })),
    ...done.map((item) => ({ item, done: true })),
  ];

  return (
    <>
      {selecting ? (
        <InboxSelectionBar
          count={picked.length}
          all={selection.all}
          low={picked.length > 0 && picked.every((item) => item.low)}
          onToggleAll={selection.toggleAll}
          onAction={select.act}
          onClear={select.leave}
        />
      ) : (
        <InboxColumnHead unread={unread.length}>
          {open.length ? (
            <IconButton
              size={control}
              variant="quiet"
              aria-label={t('inbox.selection.start')}
              title={t('inbox.selection.start')}
              onClick={select.start}
            >
              <ListChecks />
            </IconButton>
          ) : null}
          <IconButton
            size={control}
            variant="quiet"
            aria-label={t('inbox.list.refresh')}
            title={t('inbox.list.refresh')}
            aria-busy={reload.refreshing || undefined}
            onClick={reload.refresh}
          >
            <RotateCwIcon className={reload.refreshing ? 'motion-safe:animate-spin' : undefined} />
          </IconButton>
          <InboxFilterMenu
            filter={search.filter}
            typeCounts={counts.types}
            projects={projectOptions(inbox.projects, counts, t)}
            showDone={search.showDone}
            pullsShown={pullsShown}
            dirty={search.dirty}
            onTypeChange={search.setType}
            onProjectChange={search.setProject}
            onShowDoneChange={search.setShowDone}
            onPullsShownChange={setPullsShown}
            onClear={search.clear}
            size={control}
          />
        </InboxColumnHead>
      )}
      <div className={cn('shrink-0 pb-1.5', phone && 'pt-2.5')}>
        <SidebarSearchField
          value={search.query}
          onChange={search.setQuery}
          label={t('inbox.list.search')}
          clearLabel={t('inbox.list.clearSearch')}
        />
        {chips.length ? <InboxFilterChips chips={chips} /> : null}
      </div>

      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto pb-4">
        {inbox.error ? (
          <ErrorAlert
            error={inbox.error}
            fallback={t('inbox.list.failed')}
            className="mx-3 mt-2"
            action={
              <Button
                variant="ghost"
                size="sm"
                disabled={reload.refreshing}
                onClick={reload.refresh}
              >
                {t('common.retry')}
              </Button>
            }
          />
        ) : null}
        {inbox.pullsSyncing ? (
          <p role="status" className="mx-4 mt-2 text-xs text-fg-muted">
            {t('inbox.list.pullsSyncing')}
          </p>
        ) : null}
        {marks.error ? (
          <ErrorAlert
            error={marks.error}
            fallback={t('inbox.list.markFailed')}
            onDismiss={marks.dismiss}
            className="mx-3 mt-2"
          />
        ) : null}

        {rows.length === 0 ? (
          <InboxListEmpty noneMatching={noneMatching} />
        ) : (
          <InboxRows className="px-2">
            {rows.map(({ item, done: isDone }) => {
              const copy = inboxCopy(item, t);
              const active = !isDone && item.key === current?.key;
              return (
                <InboxRow
                  key={item.key}
                  item={item}
                  sender={copy.sender}
                  title={copy.short}
                  preview={copy.body}
                  meta={item.low && !isDone ? t('inbox.list.low') : formatAge(item.since, now, t)}
                  unread={!isDone && !active && !read.has(item.key)}
                  active={active}
                  done={isDone}
                  marks={marks}
                  selected={!isDone && selection.has(item.key)}
                  selecting={selecting}
                  onSelect={(on, range) => selection.toggle(item.key, on, range)}
                />
              );
            })}
          </InboxRows>
        )}

        {inbox.snoozed.length ? (
          <InboxSnoozedList
            snoozed={inbox.snoozed}
            onBringBack={(item) => marks.apply('bringBack', item)}
          />
        ) : null}
      </div>
    </>
  );
}
