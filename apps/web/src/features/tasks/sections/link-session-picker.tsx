import {
  Button,
  ChipSelectCombobox,
  ChipSelectEmpty,
  ChipSelectItem,
  ChipSelectList,
  ChipSelectPopup,
  ChipSelectSearch,
  dotVariants,
  Popover,
  PopoverTrigger,
  Skeleton,
} from '@oppenheimer/design-system-web';
import { Paperclip } from '@oppenheimer/design-system-web/icons';
import type { SessionEntity, TaskEntity } from '@oppenheimer/frontend-consumer';
import { sessionStateOf } from '@oppenheimer/frontend-consumer';
import {
  useHosts,
  useLinkTaskSession,
  useProject,
  useSessions,
} from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, LoadingStatus } from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SessionAge } from '../components/session-age';
import { SESSION_STATUS } from '../lib/session-state';

/**
 * Link existing: a pane under the button, not a dialog over the task's. It
 * searches the workspace's sessions this task is not on yet, the task's
 * project's first under its name; Enter links the first match. A session may
 * be on several tasks. Linking moves a task in To do to In progress, unless
 * it moved since the pane opened. A sessions read that fails says so above
 * the rows, with Retry, apart from a link that failed.
 */
export function LinkSessionPicker({ task }: { task: TaskEntity }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  // Read by id: the task's project may be past the walk of every project.
  // Named once read: `…` while it is on its way, and said when it failed (a refetch on focus asks again).
  const projectRead = useProject(task.projectId);
  const projectName =
    projectRead.data?.name ?? (projectRead.isError ? t('common.projectPicker.unread') : '…');
  const sessionsRead = useSessions({
    select: (rows) =>
      rows.filter((row) => !task.sessions.some((link) => link.sessionId === row.id)),
  });
  const free = sessionsRead.data;
  const { data: online } = useHosts({
    select: (rows) => new Map(rows.map((row) => [row.id, row.online])),
  });
  const link = useLinkTaskSession({
    onSuccess: () => {
      setOpen(false);
      setQuery('');
    },
  });

  const term = query.trim().toLowerCase();
  const matching = (free ?? []).filter(
    (row) =>
      !term ||
      `${row.name} ${row.cwdCheckout?.repositoryName ?? ''} ${row.agent}`
        .toLowerCase()
        .includes(term),
  );
  const mine = matching.filter((row) => row.projectId === task.projectId);
  const others = matching.filter((row) => row.projectId !== task.projectId);
  const pick = (session: SessionEntity) =>
    link.mutate({ id: task.id, sessionId: session.id, seenStatus: task.status });

  const row = (session: SessionEntity) => (
    <ChipSelectItem
      key={session.id}
      disabled={link.isPending}
      leading={
        <span
          className={dotVariants({
            state:
              SESSION_STATUS[
                sessionStateOf(session, session.hostId ? online?.get(session.hostId) : undefined)
              ],
          })}
        />
      }
      trailing={
        <>
          <span className="shrink-0 font-mono text-[11px] text-fg-subtle">
            {session.cwdCheckout?.repositoryName}
          </span>
          <span className="figures w-7 shrink-0 text-right font-mono text-[11px] text-fg-subtle">
            <SessionAge date={session.createdAt} />
          </span>
        </>
      }
      mono
      onClick={() => pick(session)}
    >
      {session.name}
    </ChipSelectItem>
  );
  const heading = (label: string) => (
    <span className="px-2.5 pt-2 pb-1 text-[11px] font-medium tracking-[0.02em] text-fg-subtle uppercase">
      {label}
    </span>
  );

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery('');
      }}
    >
      <PopoverTrigger render={<Button type="button" variant="ghost" size="sm" />}>
        <Paperclip />
        {t('tasks.dialog.linkExisting')}
      </PopoverTrigger>
      <ChipSelectPopup width={380} maxHeight={260} side="bottom" align="start">
        {/* The first session is lit from the start, so typing and Enter links the best match. */}
        <ChipSelectCombobox query={query} onQueryChange={setQuery} autoHighlight="always">
          <ChipSelectSearch
            placeholder={t('tasks.link.search')}
            aria-label={t('tasks.link.search')}
          />
          <ErrorAlert
            error={link.error}
            fallback={t('tasks.link.failed')}
            onDismiss={link.reset}
            className="m-1"
          />
          <ErrorAlert
            message={sessionsRead.isError ? t('sessions.sidebar.loadFailed') : null}
            className="m-1"
            action={
              <Button
                size="sm"
                variant="outline"
                disabled={sessionsRead.isFetching}
                onClick={() => void sessionsRead.refetch()}
              >
                {t('common.retry')}
              </Button>
            }
          />
          <ChipSelectList aria-label={t('tasks.link.search')} className="flex flex-col">
            {mine.length ? heading(t('tasks.link.inProject', { name: projectName })) : null}
            {mine.map(row)}
            {mine.length && others.length ? heading(t('tasks.link.others')) : null}
            {others.map(row)}
            {sessionsRead.isPending ? (
              // The sessions have not answered: rows to come, not "no sessions".
              <div aria-busy className="flex flex-col">
                <LoadingStatus />
                {['w-40', 'w-28', 'w-36'].map((width) => (
                  <span key={width} aria-hidden className="flex h-6.5 items-center gap-2 px-2.5">
                    <Skeleton shape="pill" className="size-1.5 shrink-0" />
                    <Skeleton shape="sm" className={`h-2.5 ${width}`} />
                  </span>
                ))}
              </div>
            ) : null}
            {free && matching.length === 0 ? (
              <ChipSelectEmpty>
                {free.length
                  ? t('tasks.link.noMatch', { query: query.trim() })
                  : t('tasks.link.empty')}
              </ChipSelectEmpty>
            ) : null}
          </ChipSelectList>
        </ChipSelectCombobox>
      </ChipSelectPopup>
    </Popover>
  );
}
