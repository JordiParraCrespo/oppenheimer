import {
  Button,
  SessionItemSkeleton,
  SessionList,
  SidebarEmptyRow,
  SidebarProjectGroup,
  SidebarProjectHeader,
  useDebouncedValue,
  useNow,
} from '@oppenheimer/design-system-web';
import { sessionSearchOf } from '@oppenheimer/frontend-consumer';
import { useClosedSessions } from '@oppenheimer/frontend-consumer/react';
import { CORE_CONFIG } from '@oppenheimer/frontend-core/config';
import { ErrorAlert, LoadMore } from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DeletedSessionRow } from './deleted-session-row';

/**
 * The sidebar's Deleted section, below the projects: the closed sessions,
 * which the live list above leaves out because they pile up with every
 * session deleted. It is folded until the reader opens it, and nothing is
 * read while it is; open, it reads a page at a time from the API, newest
 * activity first, with Load more at its foot.
 *
 * The sidebar's search, once typing settles, is asked of the API over every
 * closed session, not only the pages read, and the section opens on its
 * matches unless the reader folded it. While the next search is on its way
 * the previous answer stays, dimmed. A first read or a search that fails
 * says so with Try again, never "no match"; a later page that fails says so
 * at the foot and keeps the rows read. The heading's count is the API's
 * total for what is shown, and there is none until it has answered.
 *
 * The filter menu does not narrow it: the sidebar draws it only while no
 * facet is picked.
 */
export function DeletedSessions({ query }: { query: string }) {
  const { t } = useTranslation();
  const term = useDebouncedValue(query.trim(), CORE_CONFIG.input.searchDebounceMs);
  // Null until the reader folds or opens it: folded, and open while a search is.
  const [opened, setOpened] = useState<boolean | null>(null);
  const open = opened ?? term.length > 0;
  const closed = useClosedSessions(sessionSearchOf(term, t('projects.unassigned')), {
    enabled: open,
  });
  const now = useNow(CORE_CONFIG.clock.everyMinuteMs);
  const retry = (
    <Button size="sm" variant="outline" onClick={closed.retry}>
      {t('common.retry')}
    </Button>
  );

  function body() {
    if (closed.failed) {
      return (
        <ErrorAlert
          error={closed.failed}
          fallback={t(
            term ? 'sessions.sidebar.deleted.searchFailed' : 'sessions.sidebar.deleted.loadFailed',
          )}
          action={retry}
          className="mx-3 mb-2"
        />
      );
    }
    if (!closed.read || (closed.searching && closed.rows.length === 0)) {
      return (
        <SessionList aria-busy>
          <SessionItemSkeleton index={0} />
          <SessionItemSkeleton index={1} />
        </SessionList>
      );
    }
    if (closed.rows.length === 0) {
      return (
        <SidebarEmptyRow>
          {term
            ? t('sessions.sidebar.deleted.noMatches', { query: term })
            : t('sessions.sidebar.deleted.empty')}
        </SidebarEmptyRow>
      );
    }
    return (
      <>
        <ErrorAlert
          error={closed.error}
          fallback={t('sessions.sidebar.deleted.loadFailed')}
          action={retry}
          className="mx-3 mb-2"
        />
        <SessionList
          aria-busy={closed.searching || undefined}
          className={closed.searching ? 'opacity-60' : undefined}
        >
          {closed.rows.map((session) => (
            <DeletedSessionRow key={session.id} session={session} now={now} />
          ))}
        </SessionList>
        <LoadMore
          list={closed}
          label={t('sessions.sidebar.deleted.loadMore')}
          pendingLabel={t('sessions.sidebar.deleted.loadingMore')}
          failedFallback={t('sessions.sidebar.deleted.moreFailed')}
          className="mx-3 mt-1 self-start"
        />
      </>
    );
  }

  return (
    <SidebarProjectGroup>
      <SidebarProjectHeader
        name={t('sessions.sidebar.deleted.title')}
        count={open && closed.read ? closed.total : undefined}
        open={open}
        onOpenChange={setOpened}
      />
      {open ? body() : null}
    </SidebarProjectGroup>
  );
}
