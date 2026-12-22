import type { SessionDecision } from '@oppenheimer/shared/schemas/session-decision';
import { describe, expect, it } from 'vitest';
import { AutomationRunEntity } from '../../automations/automation.entity';
import {
  BotApprovalEntity,
  WorkspaceBotApprovalEntity,
  WorkspaceBotNoticeEntity,
} from '../../bots/bot-conversation.entity';
import { GmailConnectionEntity } from '../../mail/gmail-connection.entity';
import { ProjectEntity } from '../../projects/project.entity';
import { PullRequestEntity } from '../../pull-requests/pull-request.entity';
import {
  SessionEntity,
  type SessionGroup,
  type SessionState,
  type SessionUnattended,
} from '../../sessions/session.entity';
import { TaskEntity } from '../../tasks/task.entity';
import {
  WhatsappAccountEntity,
  type WhatsappAccountStatus,
} from '../../whatsapp/whatsapp-account.entity';
import {
  composeInbox,
  type InboxSources,
  inboxSubject,
  sessionItemKey,
  sessionItems,
} from '../inbox-item';
import { InboxMarkEntity } from '../inbox-mark.entity';
import { InboxReportEntity } from '../inbox-report.entity';

/**
 * The Inbox: an item per occurrence of a wait, newest first, filed under its
 * projects, and the reader's marks applied to that occurrence only — so a new
 * wait comes back however the last one was marked.
 */

const NOW = Date.parse('2026-10-26T12:00:00Z');
const at = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000);

function session(
  id: string,
  {
    state = 'waiting-on-you',
    lifecycle = 'open',
    observedSince = at(10),
    stateSeq = 1,
    projectId = 'p-app',
    decision = null,
    unattended = null,
  }: {
    decision?: SessionDecision | null;
    state?: SessionGroup;
    lifecycle?: SessionState;
    observedSince?: Date | null;
    stateSeq?: number;
    projectId?: string;
    unattended?: SessionUnattended | null;
  } = {},
): SessionEntity {
  return new SessionEntity({
    id,
    organizationId: 'org-1',
    projectId,
    hostId: 'host-1',
    name: `Session ${id}`,
    slug: id,
    agent: 'claude-code',
    launch: { model: null, permission: 'ask', effort: null },
    state,
    lifecycle,
    cwdCheckoutId: null,
    checkouts: [],
    stoppedAt: null,
    hints: [],
    createdAt: at(120),
    place: 'worktree',
    folderPath: null,
    closeRequest: null,
    closeRefusal: null,
    observedSince,
    lastEventAt: at(5),
    stateSeq,
    decision,
    unattended,
  });
}

const permission = (id: string): SessionDecision => ({
  kind: 'permission',
  id,
  title: 'Do you want to proceed?',
  detail: 'pnpm generate:api-client',
  options: [{ label: 'Yes' }, { label: 'No' }],
});

const question = (id: string): SessionDecision => ({
  kind: 'question',
  id,
  questions: [
    {
      header: 'Scope',
      question: 'Which screens?',
      multiSelect: false,
      options: [
        { label: 'Wallet', description: null },
        { label: 'All', description: null },
      ],
    },
  ],
});

function approval(id: string, minutesAgo: number, sessionId: string | null = null) {
  return new WorkspaceBotApprovalEntity(
    new BotApprovalEntity(
      id,
      't-1',
      'sessions_start',
      'Start a session',
      'pending',
      null,
      at(minutesAgo),
    ),
    'bot-1',
    'Ops',
    sessionId,
    {},
  );
}

function pull(
  number: number,
  {
    scope = 'requested',
    blocker = null,
    headSha = 'aaa111',
    openedMinutesAgo = 60,
    githubRepoId = 42,
  }: {
    scope?: 'mine' | 'requested' | 'watching';
    blocker?: 'conflicts' | null;
    headSha?: string;
    openedMinutesAgo?: number;
    githubRepoId?: number;
  } = {},
) {
  return new PullRequestEntity({
    installationId: 'inst-1',
    githubRepoId,
    repository: 'acme/app',
    number,
    title: `PR ${number}`,
    author: 'octo',
    authorKind: 'person',
    headRef: 'feature',
    scope,
    lane: 'quick',
    laneReason: { code: 'small_change', lines: 10, files: 1 },
    additions: 5,
    deletions: 5,
    checks: 'passing',
    mergeable: true,
    blocker,
    waitingSeconds: openedMinutesAgo * 60,
    draft: false,
    htmlUrl: `https://github.com/acme/app/pull/${number}`,
    checksRefusal: null,
    unread: [],
    headSha,
    openedAt: at(openedMinutesAgo),
  });
}

function run(id: string, minutesAgo: number, projectId: string | null = 'p-app') {
  return new AutomationRunEntity({
    id,
    automationId: 'auto-1',
    automationName: 'Nightly audit',
    automationDeleted: false,
    projectId,
    status: 'failed',
    outcome: 'failed' as never,
    skipReason: null,
    cause: 'schedule' as never,
    causeSummary: { label: 'Schedule', text: 'Every night', eventType: 'schedule' },
    title: 'Audit',
    sessionId: null,
    branch: null,
    revisionNumber: 1,
    agent: 'claude-code',
    model: null,
    hostId: 'host-1',
    createdAt: at(minutesAgo + 5),
    startedAt: at(minutesAgo + 4),
    endedAt: at(minutesAgo),
    durationMs: 60_000,
    turn: null,
  });
}

function project(id: string, repoIds: string[], isUnassigned = false) {
  return new ProjectEntity(
    id,
    id,
    id,
    isUnassigned,
    null,
    null,
    repoIds.map((githubRepoId) => ({
      id: githubRepoId,
      installationId: 'inst-1',
      githubRepoId,
      fullName: `acme/${githubRepoId}`,
      isDefault: true,
      baseBranch: 'main',
    })),
    at(1000),
    at(1000),
  );
}

function sources(overrides: Partial<InboxSources> = {}): InboxSources {
  return {
    sessions: [],
    approvals: [],
    requested: [],
    mine: [],
    failedRuns: [],
    botNotices: [],
    reports: [],
    tasks: [],
    whatsappAccounts: [],
    gmailConnections: [],
    projects: [project('p-app', ['42']), project('p-web', ['42']), project('p-none', [], true)],
    ...overrides,
  };
}

const mark = (itemKey: string, kind: InboxMarkEntity['mark'], until: Date | null = null) =>
  new InboxMarkEntity(itemKey, kind, until, at(1));

describe('composeInbox: what needs you, and in what order', () => {
  it('lists every kind newest first, whatever its kind, and a Low item after all of them', () => {
    const view = composeInbox(
      sources({
        sessions: [
          session('s-new', { observedSince: at(2) }),
          session('s-old', { observedSince: at(50) }),
        ],
        approvals: [approval('a-1', 20), approval('a-low', 1)],
        requested: [pull(1, { openedMinutesAgo: 30 })],
        mine: [pull(2, { scope: 'mine', openedMinutesAgo: 70 })],
        failedRuns: [run('r-1', 90), run('r-2', 5)],
      }),
      [mark('approval:a-low', 'low')],
      NOW,
    );
    expect(view.open.map((item) => item.key)).toEqual([
      sessionItemKey(session('s-new', { observedSince: at(2) })),
      'run:r-2',
      'approval:a-1',
      'pull:42#1@aaa111',
      sessionItemKey(session('s-old', { observedSince: at(50) })),
      'pull:42#2@aaa111',
      'run:r-1',
      'approval:a-low',
    ]);
  });

  it('leaves out what does not need you: a working session, and your pull request that is blocked', () => {
    const view = composeInbox(
      sources({
        sessions: [session('s-1', { state: 'working' })],
        mine: [pull(3, { scope: 'mine', blocker: 'conflicts' })],
      }),
      [],
      NOW,
    );
    expect(view.open).toEqual([]);
  });

  it('files a pull request under every project holding its repository, and the Unassigned project under none', () => {
    const view = composeInbox(
      sources({
        requested: [pull(1)],
        sessions: [session('s-1', { projectId: 'p-none' })],
        failedRuns: [run('r-1', 5, null)],
      }),
      [],
      NOW,
    );
    const projects = Object.fromEntries(view.open.map((item) => [item.kind, item.projectIds]));
    expect(projects).toEqual({ pull: ['p-app', 'p-web'], session: [], run: [] });
  });

  it('files an approval under the project of the session it concerns', () => {
    const view = composeInbox(
      sources({
        sessions: [session('s-1', { state: 'working', projectId: 'p-web' })],
        approvals: [approval('a-1', 1, 's-1')],
      }),
      [],
      NOW,
    );
    expect(view.open[0]?.projectIds).toEqual(['p-web']);
  });
});

describe('composeInbox: marks apply to one occurrence', () => {
  it('hides a done item from the list and keeps it for Show done; a deleted one is gone', () => {
    const view = composeInbox(
      sources({ approvals: [approval('a-1', 5), approval('a-2', 4)] }),
      [mark('approval:a-1', 'done'), mark('approval:a-2', 'deleted')],
      NOW,
    );
    expect(view.open).toEqual([]);
    expect(view.done.map((item) => item.key)).toEqual(['approval:a-1']);
  });

  // Answered from this tab, its source not caught up yet: out of every list,
  // so the counts the header, the bar and the rail draw match the rows.
  it('leaves out an occurrence answered here, and only that one', () => {
    const view = composeInbox(
      sources({ approvals: [approval('a-1', 5), approval('a-2', 4)] }),
      [mark('approval:a-1', 'done')],
      NOW,
      new Set(['approval:a-1', 'approval:a-2']),
    );
    expect(view).toEqual({ open: [], done: [], snoozed: [] });
    const later = composeInbox(
      sources({ approvals: [approval('a-1', 5), approval('a-3', 4)] }),
      [],
      NOW,
      new Set(['approval:a-1']),
    );
    expect(later.open.map((item) => item.key)).toEqual(['approval:a-3']);
  });

  it('brings a pull request back when a new push changes its head commit', () => {
    const view = composeInbox(
      sources({ requested: [pull(1, { headSha: 'bbb222' })] }),
      [mark('pull:42#1@aaa111', 'done')],
      NOW,
    );
    expect(view.open.map((item) => item.key)).toEqual(['pull:42#1@bbb222']);
  });

  it('brings a session back when it blocks again, and a failure back when it fails again', () => {
    const blockedAgain = session('s-1', { observedSince: at(1) });
    const failedAgain = session('s-2', { lifecycle: 'failed', observedSince: null, stateSeq: 5 });
    const view = composeInbox(
      sources({ sessions: [blockedAgain, failedAgain] }),
      [mark(`session:s-1:${at(30).toISOString()}`, 'done'), mark('session:s-2:s3', 'done')],
      NOW,
    );
    expect(view.open.map((item) => item.key)).toEqual([
      `session:s-1:${at(1).toISOString()}`,
      'session:s-2:s5',
    ]);
  });

  it('names a session waiting on a decision by the decision, so a follow-up question is a new item', () => {
    const asked = session('s-1', { decision: question('toolu_2') });
    const view = composeInbox(
      sources({ sessions: [asked] }),
      [mark('session:s-1:toolu_1', 'done')],
      NOW,
    );
    expect(view.open.map((item) => item.key)).toEqual(['session:s-1:toolu_2']);
    expect(view.done).toEqual([]);
  });

  it('keeps a marked decision marked while the agent still waits on it', () => {
    const asked = session('s-1', { decision: permission('perm-a') });
    const view = composeInbox(
      sources({ sessions: [asked] }),
      [mark('session:s-1:perm-a', 'done')],
      NOW,
    );
    expect(view.open).toEqual([]);
    expect(view.done.map((item) => item.key)).toEqual(['session:s-1:perm-a']);
  });

  // Done on a card whose answer is still owed writes only its mark: the bot
  // and the agent keep waiting, the card stays put away while they do, and
  // their next wait is a new item.
  it('keeps a pending approval and decision put away while they wait, and lists the next ones', () => {
    const marks = [mark('approval:a-1', 'done'), mark('session:s-1:perm-a', 'done')];
    const waiting = composeInbox(
      sources({
        approvals: [approval('a-1', 5)],
        sessions: [session('s-1', { decision: permission('perm-a') })],
      }),
      marks,
      NOW,
    );
    expect(waiting.open).toEqual([]);
    expect(waiting.done.map((item) => item.key).sort()).toEqual([
      'approval:a-1',
      'session:s-1:perm-a',
    ]);

    const next = composeInbox(
      sources({
        approvals: [approval('a-1', 5), approval('a-2', 1)],
        sessions: [session('s-1', { decision: permission('perm-b') })],
      }),
      marks,
      NOW,
    );
    expect(next.open.map((item) => item.key).sort()).toEqual([
      'approval:a-2',
      'session:s-1:perm-b',
    ]);
  });

  it('names a blocked session with no decision by when it blocked, as before', () => {
    expect(sessionItemKey(session('s-1', { observedSince: at(3) }))).toBe(
      `session:s-1:${at(3).toISOString()}`,
    );
  });

  it('sorts a deprioritized item after everything else, read as Low', () => {
    const view = composeInbox(
      sources({ approvals: [approval('a-1', 60)], failedRuns: [run('r-1', 1)] }),
      [mark('approval:a-1', 'low')],
      NOW,
    );
    expect(view.open.map((item) => [item.key, item.low])).toEqual([
      ['run:r-1', false],
      ['approval:a-1', true],
    ]);
  });

  it('lists a snoozed item under Snoozed until its snooze ends, then back in the list', () => {
    const marks = [mark('run:r-1', 'snoozed', new Date(NOW + 60 * 60_000))];
    const before = composeInbox(sources({ failedRuns: [run('r-1', 1)] }), marks, NOW);
    expect(before.open).toEqual([]);
    expect(before.snoozed.map(({ item }) => item.key)).toEqual(['run:r-1']);

    const after = composeInbox(sources({ failedRuns: [run('r-1', 1)] }), marks, NOW + 61 * 60_000);
    expect(after.open.map((item) => item.key)).toEqual(['run:r-1']);
    expect(after.snoozed).toEqual([]);
  });
});

describe('inboxSubject: what an occurrence is an occurrence of', () => {
  it('is the session for every wait of a session, and the pull request for every push', () => {
    expect(inboxSubject('session:s1:perm-abc')).toBe('session:s1');
    expect(inboxSubject('session:s1:2026-10-27T01:00:00.000Z')).toBe('session:s1');
    expect(inboxSubject('session:s1:s3')).toBe('session:s1');
    expect(inboxSubject('pull:821374923#14@30f52fcb')).toBe('pull:821374923#14');
    expect(inboxSubject('approval:a1')).toBe('approval:a1');
    expect(inboxSubject('run:r1')).toBe('run:r1');
    expect(inboxSubject('report:rep1')).toBe('report:rep1');
  });
});

describe('composeInbox: what an agent told you', () => {
  const told = (id: string, noticeId: string, minutesAgo: number) =>
    new SessionEntity({
      ...session(id, { state: 'working' }),
      notice: { id: noticeId, text: 'Tests pass.', at: at(minutesAgo) },
    });

  it('lists a notice from a session that needs nothing else, by when it came', () => {
    const view = composeInbox(
      sources({ sessions: [told('s1', 'n1', 3), session('s2', { observedSince: at(1) })] }),
      [],
      NOW,
    );
    expect(view.open.map((item) => item.key)).toEqual([
      expect.stringMatching(/^session:s2:/),
      'notice:s1:n1',
    ]);
    expect(view.open[1]).toMatchObject({ kind: 'notice', since: at(3), projectIds: ['p-app'] });
  });

  // The regression: a notice keyed by its session alone, so marking one done
  // hid every notice the agent sent after it.
  it('brings the next notice back after the last one was marked done', () => {
    const done = [mark('notice:s1:n1', 'done')];
    expect(composeInbox(sources({ sessions: [told('s1', 'n1', 3)] }), done, NOW).open).toEqual([]);
    expect(
      composeInbox(sources({ sessions: [told('s1', 'n2', 1)] }), done, NOW).open.map(
        (item) => item.key,
      ),
    ).toEqual(['notice:s1:n2']);
    expect(inboxSubject('notice:s1:n2')).toBe('notice:s1');
  });
});

describe('composeInbox: sessions the backend marks unattended', () => {
  const quiet = (id: string, key: string, minutesAgo: number) =>
    session(id, {
      state: 'idle',
      unattended: { key, since: at(minutesAgo), afterMinutes: 10 },
    });

  it('lists every session the backend reports unattended, using its key and since timestamp', () => {
    const view = composeInbox(
      sources({
        sessions: [
          quiet('s1', 'unattended:s1:act:4', 35),
          session('s2', { state: 'idle', unattended: null }),
        ],
      }),
      [],
      NOW,
    );
    expect(view.open).toHaveLength(1);
    expect(view.open[0]).toMatchObject({
      kind: 'unattended',
      key: 'unattended:s1:act:4',
      since: at(35),
      projectIds: ['p-app'],
    });
    expect(inboxSubject('unattended:s1:act:4')).toBe('unattended:s1');
  });

  // The regression: the reader turned the reminders off in the sidebar and the
  // Inbox (and the rail's count) still listed them.
  it('lists none when the reader turned them off', () => {
    const view = composeInbox(
      sources({ sessions: [quiet('s1', 'unattended:s1:act:4', 45)] }),
      [],
      NOW,
      new Set(),
      { unattended: false },
    );
    expect(view.open).toEqual([]);
  });

  // The reader muted this one session from its row: it must not remind them,
  // while every other session still does. The API answers a muted session
  // with no `unattended`; one muted a moment ago may still carry the last
  // answer's, and the flag alone keeps it out.
  it('lists none for a session the reader muted, and still the others', () => {
    const view = composeInbox(
      sources({
        sessions: [
          quiet('s1', 'unattended:s1:act:4', 45).with({ muted: true }),
          quiet('s2', 'unattended:s2:turn:7', 45),
        ],
      }),
      [],
      NOW,
    );
    expect(view.open.map((item) => item.key)).toEqual(['unattended:s2:turn:7']);
  });

  // Regression: a blocked session whose "waiting on you" item was marked Done
  // was told about nowhere. Done on the wait leaves the reminder standing.
  it('still reminds a blocked session whose wait was marked done', () => {
    const blocked = quiet('s1', 'unattended:s1:act:4', 480).with({
      state: 'waiting-on-you',
      lifecycle: 'open',
      observedSince: at(479),
    });
    const waitKey = composeInbox(sources({ sessions: [blocked] }), [], NOW).open.find(
      (item) => item.kind !== 'unattended',
    )?.key;
    expect(waitKey).toBeDefined();
    const view = composeInbox(
      sources({ sessions: [blocked] }),
      [mark(waitKey as string, 'done')],
      NOW,
    );
    expect(view.open.map((item) => item.key)).toEqual(['unattended:s1:act:4']);
  });

  it('keeps a Done mark on one quiet period and surfaces the next period under its new key', () => {
    const done = [mark('unattended:s1:turn:7', 'done')];
    expect(
      composeInbox(sources({ sessions: [quiet('s1', 'unattended:s1:turn:7', 40)] }), done, NOW)
        .open,
    ).toEqual([]);
    expect(
      composeInbox(
        sources({ sessions: [quiet('s1', 'unattended:s1:act:9', 31)] }),
        done,
        NOW,
      ).open.map((item) => item.key),
    ).toEqual(['unattended:s1:act:9']);
  });
});

describe('composeInbox: what a bot told you', () => {
  const told = (noticeId: string, minutesAgo: number, botId = 'bot-1') =>
    new WorkspaceBotNoticeEntity(noticeId, botId, 'Ops', 'Release 1.4 is out.', at(minutesAgo));

  it("lists a bot's notice among the other items, newest first, under no project", () => {
    const view = composeInbox(
      sources({ botNotices: [told('n1', 3)], sessions: [session('s2', { observedSince: at(1) })] }),
      [],
      NOW,
    );
    expect(view.open.map((item) => item.key)).toEqual([
      expect.stringMatching(/^session:s2:/),
      'botnotice:bot-1:n1',
    ]);
    expect(view.open[1]).toMatchObject({ kind: 'botNotice', since: at(3), projectIds: [] });
  });

  // The regression: a bot's notice keyed by its bot alone, so marking one done
  // hid every notice the bot sent after it.
  it('brings the next notice back after the last one was marked done', () => {
    const done = [mark('botnotice:bot-1:n1', 'done')];
    const first = composeInbox(sources({ botNotices: [told('n1', 3)] }), done, NOW);
    expect(first.open).toEqual([]);
    expect(first.done.map((item) => item.key)).toEqual(['botnotice:bot-1:n1']);
    expect(
      composeInbox(sources({ botNotices: [told('n2', 1)] }), done, NOW).open.map(
        (item) => item.key,
      ),
    ).toEqual(['botnotice:bot-1:n2']);
    expect(inboxSubject('botnotice:bot-1:n2')).toBe('botnotice:bot-1');
  });
});

describe('composeInbox: a problem an agent reported', () => {
  const reported = (id: string, minutesAgo: number, status: 'open' | 'answered' = 'open') =>
    new InboxReportEntity(
      id,
      'Checkout shows a blank page',
      'Seen on the nightly run.',
      'qa-explorer',
      null,
      [],
      status,
      at(minutesAgo),
    );

  it('lists an open report among the other items, by when it was sent, under no project', () => {
    const view = composeInbox(
      sources({
        reports: [reported('rep1', 3)],
        sessions: [session('s2', { observedSince: at(1) })],
      }),
      [],
      NOW,
    );
    expect(view.open.map((item) => item.key)).toEqual([
      expect.stringMatching(/^session:s2:/),
      'report:rep1',
    ]);
    expect(view.open[1]).toMatchObject({ kind: 'report', since: at(3), projectIds: [] });
  });

  // An answered report has left the Inbox: the row the answer returns replaces
  // the open one in the cache, and must not be drawn as still waiting.
  it('leaves out a report that was answered', () => {
    const view = composeInbox(
      sources({ reports: [reported('rep1', 3, 'answered'), reported('rep2', 2)] }),
      [],
      NOW,
    );
    expect(view.open.map((item) => item.key)).toEqual(['report:rep2']);
  });

  it('hides a report marked done without an answer, and keeps it for Show done', () => {
    const view = composeInbox(
      sources({ reports: [reported('rep1', 3)] }),
      [mark('report:rep1', 'done')],
      NOW,
    );
    expect(view.open).toEqual([]);
    expect(view.done.map((item) => item.key)).toEqual(['report:rep1']);
  });
});

describe('composeInbox: a task an agent made', () => {
  const task = (
    id: string,
    {
      origin = 'agent',
      triagedAt = null,
      status = 'todo',
      projectId = 'p-app',
      minutesAgo = 5,
    }: {
      origin?: TaskEntity['origin'];
      triagedAt?: Date | null;
      status?: TaskEntity['status'];
      projectId?: string;
      minutesAgo?: number;
    } = {},
  ) =>
    new TaskEntity(
      id,
      projectId,
      null,
      status,
      'a0',
      `Task ${id}`,
      '',
      null,
      null,
      status === 'done' ? at(1) : null,
      [],
      at(minutesAgo),
      at(minutesAgo),
      null,
      1,
      null,
      origin,
      triagedAt,
    );

  it('lists one waiting for its person, by when it was made, under its project', () => {
    const view = composeInbox(sources({ tasks: [task('t-1')] }), [], NOW);
    expect(view.open.map((item) => [item.key, item.since, item.projectIds])).toEqual([
      ['task:t-1', at(5), ['p-app']],
    ]);
  });

  it('leaves out a task its person made, one taken up, and one already done', () => {
    const view = composeInbox(
      sources({
        tasks: [
          task('mine', { origin: 'person', triagedAt: at(5) }),
          task('taken', { triagedAt: at(1) }),
          task('finished', { status: 'done' }),
        ],
      }),
      [],
      NOW,
    );
    expect(view.open).toEqual([]);
  });

  it('keeps one marked done under Show done, and brings it back when the mark goes', () => {
    const sources_ = sources({ tasks: [task('t-1')] });
    const done = composeInbox(sources_, [mark('task:t-1', 'done')], NOW);
    expect(done.open).toEqual([]);
    expect(done.done.map((item) => item.key)).toEqual(['task:t-1']);
    expect(composeInbox(sources_, [], NOW).open.map((item) => item.key)).toEqual(['task:t-1']);
  });
});

describe('the session items', () => {
  it('leaves out a session that is not waiting', () => {
    expect(sessionItems([session('a', { state: 'working' })])).toEqual([]);
  });
});

const UNCHECKED_WATCH = {
  state: 'unchecked',
  checkedAt: null,
  failedAt: null,
  failure: null,
  historyResetAt: null,
} as const;

const number = (status: WhatsappAccountStatus, disconnectedAt: Date | null) =>
  new WhatsappAccountEntity(
    'wa-1',
    'host-1',
    'Shop',
    status,
    true,
    '34600111222@s.whatsapp.net',
    null,
    null,
    null,
    null,
    '2026-10-01T00:00:00Z',
    null,
    null,
    null,
    null,
    null,
    disconnectedAt,
  );

const gmail = (status: 'active' | 'revoked', disconnectedAt: Date | null) =>
  new GmailConnectionEntity(
    'gm-1',
    'ana@gmail.test',
    'Work',
    status,
    '2026-10-01T00:00:00Z',
    UNCHECKED_WATCH,
    disconnectedAt,
  );

const keysOf = (overrides: Partial<InboxSources>, marks: InboxMarkEntity[] = []) =>
  composeInbox(sources(overrides), marks, NOW).open.map((item) => item.key);

describe('composeInbox: a WhatsApp number or a Gmail account that dropped', () => {
  it('lists each from the moment it dropped, and lets it go once it is back', () => {
    expect(
      keysOf({
        whatsappAccounts: [number('logged_out', at(20))],
        gmailConnections: [gmail('revoked', at(5))],
      }),
    ).toEqual([`gmail:gm-1:${at(5).toISOString()}`, `whatsapp:wa-1:${at(20).toISOString()}`]);
    expect(
      keysOf({
        whatsappAccounts: [number('connected', null)],
        gmailConnections: [gmail('active', null)],
      }),
    ).toEqual([]);
  });

  it('says nothing of a number never paired, nor of one being paired again', () => {
    expect(keysOf({ whatsappAccounts: [number('unlinked', null)] })).toEqual([]);
    expect(keysOf({ whatsappAccounts: [number('pairing', at(20))] })).toEqual([]);
  });

  it('comes back on the next drop, however the last one was marked', () => {
    const done = mark(`whatsapp:wa-1:${at(20).toISOString()}`, 'done');
    expect(keysOf({ whatsappAccounts: [number('logged_out', at(20))] }, [done])).toEqual([]);
    const next = `whatsapp:wa-1:${at(2).toISOString()}`;
    expect(keysOf({ whatsappAccounts: [number('logged_out', at(2))] }, [done])).toEqual([next]);
    expect(inboxSubject(next)).toBe('whatsapp:wa-1');
    expect(inboxSubject(`gmail:gm-1:${at(2).toISOString()}`)).toBe('gmail:gm-1');
  });
});
