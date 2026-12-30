import {
  BrandMark,
  Button,
  Callout,
  EmptyState,
  IconButton,
  InboxList,
  Input,
  PillTab,
  PillTabs,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@oppenheimer/design-system-web';
import {
  ArrowUpRight,
  CircleCheck,
  RefreshCw,
  Search,
  X,
} from '@oppenheimer/design-system-web/icons';
import type { TFunction } from 'i18next';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CLAUDE_ORIGIN } from '@/sessions/links';
import { NEEDS_YOU, type TrackedSession } from '@/sessions/session';
import type { SyncStatus } from '@/sessions/store';
import { byRecent } from '@/sessions/tracker';
import { age } from './age';
import { useNow } from './hooks/use-now';
import { useRefresh } from './hooks/use-refresh';
import { useStoredState } from './hooks/use-stored-state';
import { OppenheimerSection } from './oppenheimer-section';
import { SessionRow } from './session-row';

/**
 * The popup: the Inbox cut down to Claude Code cloud sessions. Active holds
 * what needs you above what is running; Done holds what finished or paused.
 * A search over titles and repositories narrows both, and stays while the
 * worker updates the list. Oppenheimer's connection is the foot.
 */
export function App() {
  const { t } = useTranslation();
  const state = useStoredState();
  const now = useNow();
  const [view, setView] = useState('active');
  const [query, setQuery] = useState('');
  const { refreshing, refresh } = useRefresh();

  if (!state) return <div className="w-100 p-5 text-fg-muted">{t('sync.checking')}</div>;

  const hasSessions = Object.keys(state.sessions).length > 0;
  const term = query.trim().toLowerCase();
  const sessions = Object.values(state.sessions)
    .filter(
      (session) =>
        !term ||
        session.title.toLowerCase().includes(term) ||
        session.repo?.toLowerCase().includes(term),
    )
    .sort(byRecent);
  const needsYou = sessions.filter((session) => NEEDS_YOU.has(session.state));
  const running = sessions.filter((session) => session.state === 'running');
  const done = sessions.filter(
    (session) => session.state === 'done' || session.state === 'stopped',
  );
  const activeCount = needsYou.length + running.length;
  const history = (hasSessions || !!query) && view === 'done';
  const empty = history ? done.length === 0 : activeCount === 0;

  return (
    <TooltipProvider>
      <div className="flex max-h-150 w-100 flex-col text-fg">
        <header className="flex items-center gap-3 px-4 pt-4 pb-3">
          <BrandMark size={36} />
          <div className="min-w-0 flex-1">
            <h1 className="font-semibold text-lg">{t('title')}</h1>
            {state.status?.ok && (
              <p className="text-xs text-fg-muted">{checkedText(t, age(state.status.at, now))}</p>
            )}
          </div>
          <Tooltip>
            <TooltipTrigger
              render={
                <IconButton
                  aria-label={t('checkNow')}
                  disabled={refreshing}
                  onClick={() => void refresh()}
                />
              }
            >
              <RefreshCw className={refreshing ? 'motion-safe:animate-spin' : undefined} />
            </TooltipTrigger>
            <TooltipContent>{t('checkNow')}</TooltipContent>
          </Tooltip>
          {hasSessions && (
            <IconButton
              variant="outline"
              aria-label={t('openClaude')}
              title={t('openClaude')}
              render={<a href={`${CLAUDE_ORIGIN}/code`} target="_blank" rel="noreferrer" />}
            >
              <ArrowUpRight />
            </IconButton>
          )}
        </header>
        <div className="flex flex-col gap-3 px-4 pb-3">
          <SyncCallout status={state.status} />
          {!hasSessions && !query ? (
            <Button render={<a href={`${CLAUDE_ORIGIN}/code`} target="_blank" rel="noreferrer" />}>
              {t('openClaude')}
              <ArrowUpRight />
            </Button>
          ) : (
            <>
              <Input
                type="search"
                aria-label={t('search')}
                placeholder={t('search')}
                leading={<Search />}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                inputClassName="[&::-webkit-search-cancel-button]:hidden"
                trailing={
                  query && (
                    <IconButton
                      size="xs"
                      aria-label={t('clearSearch')}
                      title={t('clearSearch')}
                      onClick={() => setQuery('')}
                    >
                      <X />
                    </IconButton>
                  )
                }
              />
              <div className="rounded-pill bg-control p-1">
                <PillTabs aria-label={t('groups.view')} value={view} onValueChange={setView}>
                  <PillTab className="flex-1 justify-center" value="active" count={activeCount}>
                    {t('groups.active')}
                  </PillTab>
                  <PillTab className="flex-1 justify-center" value="done" count={done.length}>
                    {t('groups.done')}
                  </PillTab>
                </PillTabs>
              </div>
            </>
          )}
        </div>
        <main key={view} className="min-h-32 flex-1 overflow-y-auto px-4 pb-3">
          {empty && (term || state.status?.ok) ? (
            <ListEmpty term={term} history={history} onClearSearch={() => setQuery('')} />
          ) : (
            <>
              {history ? (
                <Section term={term} title={t('groups.done')} sessions={done} now={now} />
              ) : null}
              {!history && !term && state.status?.ok && !needsYou.length && running.length > 0 && (
                <div className="flex items-center gap-2 px-1 py-2 text-sm text-fg-muted">
                  <CircleCheck className="size-4 text-success" />
                  <strong className="text-fg">{t('clear.title')}</strong>
                  {t('clear.stillRunning', { count: running.length })}
                </div>
              )}
              {history ? null : (
                <>
                  <Section term={term} title={t('groups.needsYou')} sessions={needsYou} now={now} />
                  <Section term={term} title={t('groups.running')} sessions={running} now={now} />
                </>
              )}
            </>
          )}
        </main>
        <OppenheimerSection
          key={state.oppenheimer ? 'connected' : 'setup'}
          connection={state.oppenheimer}
          report={state.report}
          runnerProblem={state.runnerProblem}
          chatProblem={state.chatProblem}
        />
      </div>
    </TooltipProvider>
  );
}

/**
 * A view with nothing to show: no match for the search, with the way out;
 * nothing finished yet; or nothing needing you or running.
 */
function ListEmpty({
  term,
  history,
  onClearSearch,
}: {
  term: string;
  history: boolean;
  onClearSearch: () => void;
}) {
  const { t } = useTranslation();
  if (term) {
    return (
      <EmptyState compact>
        <EmptyState.Header>
          <EmptyState.Media variant="icon">
            <Search />
          </EmptyState.Media>
          <EmptyState.Title>{t('noMatches')}</EmptyState.Title>
          <Button variant="secondary" size="sm" onClick={onClearSearch}>
            {t('clearSearch')}
          </Button>
        </EmptyState.Header>
      </EmptyState>
    );
  }
  return (
    <EmptyState compact>
      <EmptyState.Header>
        <EmptyState.Media variant="icon">
          <CircleCheck />
        </EmptyState.Media>
        <EmptyState.Title>{history ? t('noDone') : t('clear.title')}</EmptyState.Title>
        {history ? null : (
          <EmptyState.Description>{t('clear.nothingRunning')}</EmptyState.Description>
        )}
      </EmptyState.Header>
    </EmptyState>
  );
}

/** One group of rows under its name and count; nothing when the group is empty. */
function Section({
  term,
  title,
  sessions,
  now,
}: {
  title: string;
  term: string;
  sessions: TrackedSession[];
  now: number;
}) {
  if (!sessions.length) return null;
  return (
    <section aria-label={title} className="mb-2 last:mb-0">
      <h2 className="flex items-baseline gap-2 px-1 py-2 font-semibold text-sm">
        {title}
        <span className="figures text-xs text-fg-subtle">{sessions.length}</span>
      </h2>
      <InboxList className="overflow-hidden rounded-lg border border-border-subtle bg-card [&>:last-child_[data-slot=inbox-item]]:border-b-0">
        {sessions.map((session) => (
          <SessionRow term={term} key={session.id} session={session} now={now} />
        ))}
      </InboxList>
    </section>
  );
}

/** "Checked just now", "Checked 5m ago". */
function checkedText(t: TFunction, ago: string | undefined) {
  if (!ago || ago === 'now') return t('checked.now');
  return t('checked.ago', { age: ago });
}

/** The catalog key for each way a check can fail. */
const PROBLEM = {
  'signed-out': 'sync.signedOut',
  'not-found': 'sync.notFound',
  unreachable: 'sync.unreachable',
} as const satisfies Record<Extract<SyncStatus, { ok: false }>['problem'], string>;

function SyncCallout({ status }: { status: SyncStatus | undefined }) {
  const { t } = useTranslation();
  if (!status) {
    return <Callout>{t('sync.checking')}</Callout>;
  }
  if (status.ok) return null;
  return (
    <Callout tone="warning" title={status.detail}>
      {t(PROBLEM[status.problem])}
    </Callout>
  );
}
