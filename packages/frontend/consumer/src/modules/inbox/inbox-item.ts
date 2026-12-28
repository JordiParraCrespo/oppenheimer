import { inboxReportItemKey } from '@oppenheimer/shared/schemas/inbox';
import { noticeOccurrenceKey, sessionOccurrenceKey } from '@oppenheimer/shared/sessions';
import type { AutomationRunEntity } from '../automations/automation.entity';
import type {
  WorkspaceBotApprovalEntity,
  WorkspaceBotNoticeEntity,
} from '../bots/bot-conversation.entity';
import type { GmailConnectionEntity } from '../mail/gmail-connection.entity';
import type { ProjectEntity } from '../projects/project.entity';
import type { PullRequestEntity } from '../pull-requests/pull-request.entity';
import type { SessionEntity, SessionNotice, SessionUnattended } from '../sessions/session.entity';
import type { TaskEntity } from '../tasks/task.entity';
import type { WhatsappAccountEntity } from '../whatsapp/whatsapp-account.entity';
import type { InboxMarkEntity } from './inbox-mark.entity';
import type { InboxReportEntity } from './inbox-report.entity';

/**
 * The Inbox: what needs you, composed from reads the API already serves.
 * Nothing here is stored but the marks and the reports; an item is there while
 * its source says it needs you. A `notice` is a line a session's agent sent you
 * (`runner sessions notify`), read off the same sessions as a waiting session
 * is; a `botNotice` is a bot's own line (its `notify` tool), each bot's latest;
 * a `report` is a problem an unattended agent sent with its pictures, there
 * until it is answered; a `task` is one an agent made, there until its person
 * takes it up (a TODO day, a session, or Dismiss). An `unattended` session is
 * a live session the backend reports has sat quiet past the deployment's threshold without
 * conversation activity: it waits for someone to move it forward. A `whatsapp`
 * or `gmail` item is a number or an account of the reader's that was connected
 * and dropped, there until it is back or removed.
 */
export type InboxItemKind =
  | 'session'
  | 'unattended'
  | 'notice'
  | 'botNotice'
  | 'approval'
  | 'pull'
  | 'run'
  | 'report'
  | 'task'
  | 'whatsapp'
  | 'gmail';

/** Why a pull request is in the Inbox: a review asked of you, or yours, ready to merge. */
export type InboxPullReason = 'requested' | 'ready';

interface InboxItemBase {
  /** The occurrence: what a mark is keyed by, so a new wait comes back. */
  key: string;
  /** When the wait began: the list's age and its order, newest first. */
  since: Date;
  /** Every project the item belongs to; empty is No project. */
  projectIds: readonly string[];
  /** Deprioritized: after everything else, and read as Low. */
  low: boolean;
}

export type InboxItem =
  | (InboxItemBase & { kind: 'session'; session: SessionEntity })
  | (InboxItemBase & { kind: 'unattended'; session: SessionEntity; unattended: SessionUnattended })
  | (InboxItemBase & { kind: 'notice'; session: SessionEntity; notice: SessionNotice })
  | (InboxItemBase & { kind: 'botNotice'; notice: WorkspaceBotNoticeEntity })
  | (InboxItemBase & { kind: 'approval'; approval: WorkspaceBotApprovalEntity })
  | (InboxItemBase & { kind: 'pull'; pull: PullRequestEntity; reason: InboxPullReason })
  | (InboxItemBase & { kind: 'run'; run: AutomationRunEntity })
  | (InboxItemBase & { kind: 'report'; report: InboxReportEntity })
  | (InboxItemBase & { kind: 'task'; task: TaskEntity })
  | (InboxItemBase & { kind: 'whatsapp'; account: WhatsappAccountEntity })
  | (InboxItemBase & { kind: 'gmail'; connection: GmailConnectionEntity });

/** The reads, as their hooks answer them. */
export interface InboxSources {
  /** Every unresolved session; those `waiting-on-you` become items, and so does each one's notice. */
  sessions: readonly SessionEntity[];
  /** The workspace's pending approvals across its bots. */
  approvals: readonly WorkspaceBotApprovalEntity[];
  /** `GET /pulls?scope=requested`. */
  requested: readonly PullRequestEntity[];
  /** `GET /pulls?scope=mine`; those with no blocker become items. */
  mine: readonly PullRequestEntity[];
  /** Failed runs of the last day. */
  failedRuns: readonly AutomationRunEntity[];
  /** Each bot's latest notice, on the bots the caller may read. */
  botNotices: readonly WorkspaceBotNoticeEntity[];
  /** The workspace's reports; those still open become items. */
  reports: readonly InboxReportEntity[];
  /** The agents' tasks waiting for their person (`awaitsTriage`), each an item; any other is skipped. */
  tasks: readonly TaskEntity[];
  /** The reader's own WhatsApp numbers; those that dropped become items. */
  whatsappAccounts: readonly WhatsappAccountEntity[];
  /** The reader's own Gmail accounts; those that dropped become items. */
  gmailConnections: readonly GmailConnectionEntity[];
  projects: readonly ProjectEntity[];
}

/** What the Inbox lists beyond its sources: as the reader set it on this device, and what is known of their marks. */
export interface InboxOptions {
  /** Whether sessions the backend marks unattended (quiet past its threshold) are listed. */
  unattended: boolean;
  /**
   * The occurrences whose marks have been read. An item outside it is held
   * back until its mark is known, so an item marked done never shows for the
   * moment its lookup takes. Absent, every item's marks are known.
   */
  asked?: ReadonlySet<string>;
}

export interface InboxSnoozed {
  item: InboxItem;
  until: Date;
}

/** The Inbox at one moment, after the caller's marks. */
export interface InboxView {
  /** What needs you, newest first, the deprioritized last. */
  open: InboxItem[];
  /** Marked done and still needing you by its source: the list's Show done. */
  done: InboxItem[];
  /** Hidden until their snooze ends, soonest back first. */
  snoozed: InboxSnoozed[];
}

/**
 * A session's wait: a decision its agent waits on by the decision's id, so a
 * follow-up question is a new item and a mark on the last one never hides it;
 * otherwise a blocked agent by the moment it became blocked
 * (`observedSince`); a failed or stuck launch by its lifecycle's change count,
 * since the API reports no moment a failure began and the next failure is a
 * new change.
 */
export function sessionItemKey(
  session: Pick<SessionEntity, 'id' | 'lifecycle' | 'observedSince' | 'stateSeq' | 'decision'>,
): string {
  return sessionOccurrenceKey(session);
}

/**
 * What an occurrence key is an occurrence of: a session (`session:<id>`,
 * `unattended:<id>`), a
 * bot's notices (`botnotice:<bot>`), a dropped number or account
 * (`whatsapp:<id>`, `gmail:<id>`), a pull request (`pull:<repo>#<number>`),
 * or the approval, run or report itself, whose key names one wait already. A
 * session's next wait, a bot's next notice, a number's next drop, or a pull
 * request's next push, is the same subject under a new key.
 */
export function inboxSubject(key: string): string {
  if (
    key.startsWith('session:') ||
    key.startsWith('unattended:') ||
    key.startsWith('notice:') ||
    key.startsWith('botnotice:') ||
    key.startsWith('whatsapp:') ||
    key.startsWith('gmail:')
  ) {
    return key.split(':', 2).join(':');
  }
  if (key.startsWith('pull:')) return key.split('@', 1)[0];
  return key;
}

/** A notice by its session and the host's id for it: the next notice asks again. */
function noticeItemKey(session: { id: string }, notice: SessionNotice): string {
  return noticeOccurrenceKey(session.id, notice.id);
}

/** A bot's notice by the bot and the notice's own id: the next notice asks again. */
function botNoticeItemKey(notice: Pick<WorkspaceBotNoticeEntity, 'botId' | 'id'>): string {
  return `botnotice:${notice.botId}:${notice.id}`;
}

function approvalItemKey(approval: { id: string }): string {
  return `approval:${approval.id}`;
}

/** A pull request by repository, number and head commit: a new push asks again. */
function pullItemKey(pull: Pick<PullRequestEntity, 'githubRepoId' | 'number' | 'headSha'>): string {
  return `pull:${pull.githubRepoId}#${pull.number}@${pull.headSha}`;
}

function runItemKey(run: { id: string }): string {
  return `run:${run.id}`;
}

/** A task by its id: it waits once, until its person takes it up. */
function taskItemKey(task: { id: string }): string {
  return `task:${task.id}`;
}

/** A dropped number or account by the moment it dropped: the next drop asks again. */
function droppedItemKey(kind: 'whatsapp' | 'gmail', id: string, at: Date): string {
  return `${kind}:${id}:${at.toISOString()}`;
}

/** When a session's wait began, as near as its row says. */
function sessionSince(session: SessionEntity): Date {
  if (session.lifecycle === 'open' && session.observedSince) return session.observedSince;
  if (session.lifecycle === 'failed') return session.lastEventAt ?? session.createdAt;
  return session.createdAt;
}

/** Newest first, as a mail client lists, and every Low item after all of them. */
function compareInboxItems(a: InboxItem, b: InboxItem): number {
  if (a.low !== b.low) return a.low ? 1 : -1;
  const since = b.since.getTime() - a.since.getTime();
  return since !== 0 ? since : a.key.localeCompare(b.key);
}

/** An item a session list alone produces: a session waiting on you, or a session's notice. */
export type SessionInboxItem = Extract<InboxItem, { kind: 'session' | 'notice' }>;

/**
 * The items a session list alone says need you: each session waiting on you,
 * and each session's notice. `projectOf` files them; with none they carry no
 * project, which is all a reader that only alerts needs.
 */
export function sessionItems(
  sessions: readonly SessionEntity[],
  projectOf: (id: string | null | undefined) => string[] = () => [],
): SessionInboxItem[] {
  const items: SessionInboxItem[] = [];
  for (const session of sessions) {
    if (session.state !== 'waiting-on-you') continue;
    items.push({
      kind: 'session',
      session,
      key: sessionItemKey(session),
      since: sessionSince(session),
      projectIds: projectOf(session.projectId),
      low: false,
    });
  }
  for (const session of sessions) {
    if (!session.notice) continue;
    items.push({
      kind: 'notice',
      session,
      notice: session.notice,
      key: noticeItemKey(session, session.notice),
      since: session.notice.at,
      projectIds: projectOf(session.projectId),
      low: false,
    });
  }
  return items;
}

/**
 * The open sessions the backend reports have sat quiet past the deployment's
 * threshold. Eligibility, the reader's mute and the occurrence key all come
 * from the API (`session.unattended`, null for a muted session); `muted` is
 * read too, so a mute the reader just set hides the item before the API's
 * answer lands.
 */
function unattendedItems(
  sessions: readonly SessionEntity[],
  projectOf: (id: string | null | undefined) => string[],
): InboxItem[] {
  const items: InboxItem[] = [];
  for (const session of sessions) {
    if (session.muted || !session.unattended) continue;
    items.push({
      kind: 'unattended',
      session,
      unattended: session.unattended,
      key: session.unattended.key,
      since: session.unattended.since,
      projectIds: projectOf(session.projectId),
      low: false,
    });
  }
  return items;
}

/**
 * The reader's own numbers and accounts that were connected and dropped, until
 * they are back. One never paired has no `disconnectedAt`, and one being paired
 * again is already in hand, so neither is listed.
 */
function droppedItems(sources: InboxSources): InboxItem[] {
  const items: InboxItem[] = [];
  for (const account of sources.whatsappAccounts) {
    if (!account.disconnectedAt || !account.needsPairing) continue;
    items.push({
      kind: 'whatsapp',
      account,
      key: droppedItemKey('whatsapp', account.id, account.disconnectedAt),
      since: account.disconnectedAt,
      projectIds: [],
      low: false,
    });
  }
  for (const connection of sources.gmailConnections) {
    if (!connection.disconnectedAt || !connection.needsReconnect) continue;
    items.push({
      kind: 'gmail',
      connection,
      key: droppedItemKey('gmail', connection.id, connection.disconnectedAt),
      since: connection.disconnectedAt,
      projectIds: [],
      low: false,
    });
  }
  return items;
}

/**
 * Every item the sources say needs you, before any mark: one per occurrence,
 * each with its projects.
 */
function inboxItems(sources: InboxSources, options: InboxOptions): InboxItem[] {
  const placed = new Set(
    sources.projects.filter((project) => !project.isUnassigned).map((project) => project.id),
  );
  const projectOf = (id: string | null | undefined): string[] => (id && placed.has(id) ? [id] : []);
  const sessionProject = new Map(
    sources.sessions.map((session) => [session.id, session.projectId]),
  );
  const holders = (githubRepoId: number): string[] =>
    sources.projects
      .filter(
        (project) =>
          !project.isUnassigned &&
          project.repositories.some(
            (repository) => repository.githubRepoId === String(githubRepoId),
          ),
      )
      .map((project) => project.id);

  const items: InboxItem[] = sessionItems(sources.sessions, projectOf);
  if (options.unattended) {
    items.push(...unattendedItems(sources.sessions, projectOf));
  }
  for (const notice of sources.botNotices) {
    items.push({
      kind: 'botNotice',
      notice,
      key: botNoticeItemKey(notice),
      since: notice.at,
      projectIds: [],
      low: false,
    });
  }
  for (const approval of sources.approvals) {
    if (!approval.isPending) continue;
    const concerns = approval.concernsSessionId;
    items.push({
      kind: 'approval',
      approval,
      key: approvalItemKey(approval),
      since: approval.createdAt,
      projectIds: projectOf(concerns ? sessionProject.get(concerns) : null),
      low: false,
    });
  }
  const pulls = [
    ...sources.requested
      .filter((pull) => pull.scope === 'requested')
      .map((pull) => ({ pull, reason: 'requested' as const })),
    ...sources.mine
      .filter((pull) => pull.scope === 'mine' && pull.blocker === null)
      .map((pull) => ({ pull, reason: 'ready' as const })),
  ];
  for (const { pull, reason } of pulls) {
    items.push({
      kind: 'pull',
      pull,
      reason,
      key: pullItemKey(pull),
      since: pull.openedAt,
      projectIds: holders(pull.githubRepoId),
      low: false,
    });
  }
  for (const run of sources.failedRuns) {
    if (run.status !== 'failed') continue;
    items.push({
      kind: 'run',
      run,
      key: runItemKey(run),
      since: run.endedAt ?? run.createdAt,
      projectIds: projectOf(run.projectId),
      low: false,
    });
  }
  for (const report of sources.reports) {
    if (!report.isOpen) continue;
    items.push({
      kind: 'report',
      report,
      key: inboxReportItemKey(report.id),
      since: report.createdAt,
      projectIds: [],
      low: false,
    });
  }
  for (const task of sources.tasks) {
    if (!task.awaitsTriage) continue;
    items.push({
      kind: 'task',
      task,
      key: taskItemKey(task),
      since: task.createdAt,
      projectIds: projectOf(task.projectId),
      low: false,
    });
  }
  items.push(...droppedItems(sources));
  // One row per occurrence, whichever read named it first.
  const seen = new Set<string>();
  return items.filter((item) => !seen.has(item.key) && seen.add(item.key));
}

/**
 * The occurrence keys of every item the sources say needs you, the unattended
 * sessions included whatever the reader shows: what the Inbox asks the marks
 * of, so turning a list on needs no lookup of its own.
 */
export function inboxItemKeys(sources: InboxSources): string[] {
  return inboxItems(sources, { unattended: true }).map((item) => item.key);
}

/**
 * The Inbox after the caller's marks: done and deleted hide, done
 * staying under Show done; a snooze hides until it ends and lists in
 * Snoozed; low sorts last. A mark whose occurrence no source names is
 * never read: the marks are asked for by the keys the sources hold, so one on
 * an item that no longer exists costs nothing. An item whose mark is not
 * known yet (`options.asked`) is held back. `answered` are occurrences answered here whose source has not
 * caught up yet: gone from every list, so each count agrees with them.
 * `options` are the reader's own: with `unattended` off, a session left
 * unread is never listed. A session the reader muted never is either.
 */
export function composeInbox(
  sources: InboxSources,
  marks: readonly InboxMarkEntity[],
  now: number,
  answered: ReadonlySet<string> = new Set(),
  options: InboxOptions = { unattended: true },
): InboxView {
  const byKey = new Map(
    marks.filter((mark) => mark.inForce(now)).map((mark) => [mark.itemKey, mark]),
  );
  const view: InboxView = { open: [], done: [], snoozed: [] };
  for (const item of inboxItems(sources, options)) {
    if (answered.has(item.key)) continue;
    if (options.asked && !options.asked.has(item.key)) continue;
    const mark = byKey.get(item.key);
    switch (mark?.mark) {
      case 'deleted':
        break;
      case 'done':
        view.done.push(item);
        break;
      case 'snoozed':
        if (mark.until) view.snoozed.push({ item, until: mark.until });
        break;
      case 'low':
        view.open.push({ ...item, low: true });
        break;
      default:
        view.open.push(item);
    }
  }
  view.open.sort(compareInboxItems);
  view.done.sort(compareInboxItems);
  view.snoozed.sort((a, b) => a.until.getTime() - b.until.getTime());
  return view;
}
