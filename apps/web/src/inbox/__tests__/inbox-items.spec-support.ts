import {
  GmailConnectionEntity,
  type InboxItem,
  type InboxItemKind,
  WhatsappAccountEntity,
} from '@oppenheimer/frontend-consumer';
import {
  automationRunEntity,
  sessionEntity,
  taskEntity,
} from '@oppenheimer/frontend-consumer/testing';

/**
 * One whole Inbox item of each kind: real entities where the product package
 * exports them, every field of the rest, and the fields a spec is about given
 * as overrides.
 */

type Item<K extends InboxItemKind> = Extract<InboxItem, { kind: K }>;
type Overrides<K extends InboxItemKind> = Partial<Omit<Item<K>, 'kind'>>;

const AT = new Date(0);
const placed = { since: AT, projectIds: [], low: false };

export function sessionItem(fields: Overrides<'session'> = {}): Item<'session'> {
  return {
    kind: 'session',
    key: 'session:s-1:perm-a',
    ...placed,
    session: sessionEntity({ id: 's-1', state: 'waiting-on-you' }),
    ...fields,
  };
}

export function unattendedItem(fields: Overrides<'unattended'> = {}): Item<'unattended'> {
  const key = 'unattended:s-1:turn:4';
  return {
    kind: 'unattended',
    key,
    ...placed,
    session: sessionEntity({ id: 's-1' }),
    unattended: { key, since: AT, afterMinutes: 60 },
    ...fields,
  };
}

export function noticeItem(fields: Overrides<'notice'> = {}): Item<'notice'> {
  return {
    kind: 'notice',
    key: 'notice:s-1:n-1',
    ...placed,
    session: sessionEntity({ id: 's-1' }),
    notice: { id: 'n-1', text: 'Tests pass.', at: AT },
    ...fields,
  };
}

export function botNotice(
  fields: Partial<Item<'botNotice'>['notice']> = {},
): Item<'botNotice'>['notice'] {
  return { id: 'n1', botId: 'b1', botName: 'Adri', text: 'The send failed.', at: AT, ...fields };
}

export function botNoticeItem(fields: Overrides<'botNotice'> = {}): Item<'botNotice'> {
  const notice = fields.notice ?? botNotice();
  return {
    kind: 'botNotice',
    key: `botNotice:${notice.botId}:${notice.id}`,
    ...placed,
    ...fields,
    notice,
  };
}

export function approvalItem(fields: Overrides<'approval'> = {}): Item<'approval'> {
  return {
    kind: 'approval',
    key: 'approval:a-1',
    ...placed,
    approval: {
      id: 'a-1',
      turnId: 't-1',
      tool: 'sessions_start',
      summary: 'Start a session',
      status: 'pending',
      result: null,
      createdAt: AT,
      details: {
        input: {},
        subjectLabel: null,
        sharesOutside: false,
        reviewNote: null,
        reaches: ['once'],
        reach: null,
        decisions: ['approve', 'deny', 'stop'],
      },
      mail: null,
      botId: 'b-1',
      botName: 'Adri',
      sessionId: null,
      input: {},
      isPending: true,
      concernsSessionId: null,
    },
    ...fields,
  };
}

export function pullItem(fields: Overrides<'pull'> = {}): Item<'pull'> {
  const address = { installationId: 'installation-1', githubRepoId: 42, number: 1 };
  return {
    kind: 'pull',
    key: 'pull:42#1@aaa',
    ...placed,
    pull: {
      ...address,
      address,
      repository: 'acme/app',
      reference: 'app #1',
      title: 'Fix the build',
      author: 'ana',
      authorKind: 'person',
      headRef: 'fix-build',
      scope: 'requested',
      lane: 'quick',
      laneReason: { code: 'small_change', lines: 4, files: 1 },
      additions: 3,
      deletions: 1,
      checks: 'passing',
      mergeable: true,
      blocker: null,
      canMerge: true,
      hasConflicts: false,
      waitingSeconds: 60,
      draft: false,
      htmlUrl: 'https://github.com/acme/app/pull/1',
      checksRefusal: null,
      unread: [],
      headSha: 'aaa',
      openedAt: AT,
    },
    reason: 'requested',
    ...fields,
  };
}

export function runItem(fields: Overrides<'run'> = {}): Item<'run'> {
  return {
    kind: 'run',
    key: 'run:r-1',
    ...placed,
    run: automationRunEntity({ id: 'r-1', status: 'failed' }),
    ...fields,
  };
}

export function reportItem(
  report: Partial<Item<'report'>['report']> = {},
  fields: Omit<Overrides<'report'>, 'report'> = {},
): Item<'report'> {
  return {
    kind: 'report',
    key: 'report:rep1',
    ...placed,
    report: {
      id: 'rep1',
      title: 'Checkout shows a blank page',
      body: 'Seen on the nightly run.\nSafari only.',
      source: 'qa-explorer',
      link: null,
      images: [],
      status: 'open',
      createdAt: AT,
      href: null,
      isOpen: true,
      ...report,
    },
    ...fields,
  };
}

/** A task an agent made, waiting for its person to take it up. */
export function taskItem(fields: Overrides<'task'> = {}): Item<'task'> {
  return {
    kind: 'task',
    key: 'task:t-1',
    ...placed,
    task: taskEntity({
      id: 't-1',
      rank: 'a',
      title: 'Look at the flaky test',
      createdAt: AT,
      updatedAt: AT,
      origin: 'agent',
    }),
    ...fields,
  };
}

/** A paired number its phone unlinked, whose host is on unless `hostOnline` says not. */
export function whatsappItem(
  fields: Overrides<'whatsapp'> = {},
  { hostOnline = true }: { hostOnline?: boolean } = {},
): Item<'whatsapp'> {
  return {
    kind: 'whatsapp',
    key: 'whatsapp:wa-1:1970-01-01T00:00:00.000Z',
    ...placed,
    account: new WhatsappAccountEntity(
      'wa-1',
      'host-1',
      'Shop',
      'logged_out',
      hostOnline,
      '34600111222@s.whatsapp.net',
      null,
      null,
      null,
      null,
      '2026-01-01T09:00:00Z',
      null,
      null,
      null,
      null,
      null,
      AT,
    ),
    ...fields,
  };
}

/** A Gmail account whose grant Google dropped. */
export function gmailItem(fields: Overrides<'gmail'> = {}): Item<'gmail'> {
  return {
    kind: 'gmail',
    key: 'gmail:gm-1:1970-01-01T00:00:00.000Z',
    ...placed,
    connection: new GmailConnectionEntity(
      'gm-1',
      'ana@gmail.test',
      'Work',
      'revoked',
      '2026-01-01T09:00:00Z',
      undefined,
      AT,
    ),
    ...fields,
  };
}

/** An item of `kind`, for a spec that reads only what every kind has. */
export function inboxItem(
  kind: InboxItemKind,
  fields: Partial<Pick<InboxItem, 'key' | 'projectIds' | 'since' | 'low'>> = {},
): InboxItem {
  switch (kind) {
    case 'session':
      return sessionItem(fields);
    case 'unattended':
      return unattendedItem(fields);
    case 'notice':
      return noticeItem(fields);
    case 'botNotice':
      return botNoticeItem(fields);
    case 'approval':
      return approvalItem(fields);
    case 'pull':
      return pullItem(fields);
    case 'run':
      return runItem(fields);
    case 'report':
      return reportItem({}, fields);
    case 'task':
      return taskItem(fields);
    case 'whatsapp':
      return whatsappItem(fields);
    case 'gmail':
      return gmailItem(fields);
  }
}
