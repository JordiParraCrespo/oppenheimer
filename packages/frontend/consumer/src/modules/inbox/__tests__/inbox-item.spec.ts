import type { SessionDecision } from '@oppenheimer/shared/schemas/session-decision';
import { describe, expect, it } from 'vitest';
import { AutomationRunEntity } from '../../automations/automation.entity';
import {
  BotApprovalEntity,
  WorkspaceBotApprovalEntity,
  WorkspaceBotNoticeEntity,
} from '../../bots/bot-conversation.entity';
import { ProjectEntity } from '../../projects/project.entity';
import { PullRequestEntity } from '../../pull-requests/pull-request.entity';
import {
  SessionEntity,
  type SessionEntityProps,
  type SessionGroup,
  type SessionState,
} from '../../sessions/session.entity';
import { TaskEntity } from '../../tasks/task.entity';
import {
  composeInbox,
  type InboxSources,
  inboxSubject,
  newSessionItems,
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
  }: {
    decision?: SessionDecision | null;
    state?: SessionGroup;
    lifecycle?: SessionState;
    observedSince?: Date | null;
    stateSeq?: number;
    projectId?: string;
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
      'start_session',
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

describe('composeInbox: a session nobody has moved forward', () => {
  const blue = (id: string, minutesAgo: number) =>
    session(id, { state: 'ready-for-review', observedSince: at(minutesAgo) });

  it('lists a session whose finished turn has sat unread for thirty minutes, dated from the turn', () => {
    const view = composeInbox(sources({ sessions: [blue('s1', 31), blue('s2', 29)] }), [], NOW);
    expect(view.open).toHaveLength(1);
    expect(view.open[0]).toMatchObject({
      kind: 'unattended',
      key: `unattended:s1:${at(31).toISOString()}`,
      since: at(31),
      projectIds: ['p-app'],
    });
  });

  // The regression: the reader turned the reminders off in the sidebar and the
  // Inbox (and the rail's count) still listed them.
  it('lists none when the reader turned them off', () => {
    const view = composeInbox(sources({ sessions: [blue('s1', 45)] }), [], NOW, new Set(), {
      unattended: false,
    });
    expect(view.open).toEqual([]);
  });

  // The reader muted this one session from its row: it must not remind them,
  // while every other session still does.
  it('lists none for a session the reader muted, and still the others', () => {
    const view = composeInbox(
      sources({ sessions: [blue('s1', 45), blue('s2', 45)] }),
      [],
      NOW,
      new Set(),
      { unattended: true, muted: new Set(['s1']) },
    );
    expect(view.open.map((item) => item.key)).toEqual([`unattended:s2:${at(45).toISOString()}`]);
  });

  it('leaves out a session never given a turn, still working, or waiting on you, which the Inbox already lists', () => {
    const view = composeInbox(
      sources({
        sessions: [
          session('s-idle', { state: 'idle', observedSince: at(60) }),
          session('s-work', { state: 'working', observedSince: at(60) }),
          session('s-amber', { state: 'waiting-on-you', observedSince: at(60) }),
        ],
      }),
      [],
      NOW,
    );
    expect(view.open.map((item) => item.kind)).toEqual(['session']);
  });

  it('brings the next turn left unread back after the last one was marked done', () => {
    const done = [mark(`unattended:s1:${at(40).toISOString()}`, 'done')];
    expect(composeInbox(sources({ sessions: [blue('s1', 40)] }), done, NOW).open).toEqual([]);
    expect(
      composeInbox(sources({ sessions: [blue('s1', 35)] }), done, NOW).open.map(
        (item) => item.kind,
      ),
    ).toEqual(['unattended']);
    expect(inboxSubject(`unattended:s1:${at(35).toISOString()}`)).toBe('unattended:s1');
  });

  // The regression: a turn that ends is reported once, so a blue session has
  // no `observedSince`; keyed by `stateSeq`, which no turn moves, a Done on
  // one turn hid every later turn of the session.
  it('names a turn by its last event when the host confirmed no state, so the next turn comes back', () => {
    const unread = (lastEventMinutesAgo: number) =>
      new SessionEntity({
        ...session('s1', { state: 'ready-for-review', observedSince: null }),
        lastEventAt: at(lastEventMinutesAgo),
      });
    const first = composeInbox(sources({ sessions: [unread(40)] }), [], NOW).open;
    expect(first).toMatchObject([{ kind: 'unattended', since: at(40) }]);
    const done = [mark(first[0].key, 'done')];
    expect(composeInbox(sources({ sessions: [unread(40)] }), done, NOW).open).toEqual([]);
    expect(
      composeInbox(sources({ sessions: [unread(35)] }), done, NOW).open.map((item) => item.kind),
    ).toEqual(['unattended']);
  });
});

describe('composeInbox: an unattended turn named by the API', () => {
  const unread = (report: string, lastEventMinutesAgo: number) =>
    new SessionEntity({
      ...session('s1', { state: 'ready-for-review', observedSince: null }),
      lastEventAt: at(lastEventMinutesAgo),
      unreadReport: report,
    });

  // The regression: keyed by the last log entry, a rename (or a move, or a
  // hide) of a session whose turn was marked Done gave it a new key, and the
  // same turn came back thirty minutes later.
  it('keeps a Done on the turn when something else moves its log, and asks again for the next turn', () => {
    const first = composeInbox(sources({ sessions: [unread('turn:7', 40)] }), [], NOW).open;
    expect(first.map((item) => item.key)).toEqual(['unattended:s1:turn:7']);
    const done = [mark('unattended:s1:turn:7', 'done')];
    const renamedLater = unread('turn:7', 31);
    expect(composeInbox(sources({ sessions: [renamedLater] }), done, NOW).open).toEqual([]);
    expect(
      composeInbox(sources({ sessions: [unread('turn:9', 31)] }), done, NOW).open.map(
        (item) => item.key,
      ),
    ).toEqual(['unattended:s1:turn:9']);
  });
});

describe('composeInbox: a session left at its prompt, read or not', () => {
  const atPrompt = (id: string, turnMinutesAgo: number, props: Partial<SessionEntityProps> = {}) =>
    new SessionEntity({
      ...session(id, { state: 'idle', observedSince: null }),
      lastEventAt: at(1),
      lastReport: { hash: 'turn:7', at: at(turnMinutesAgo) },
      ...props,
    });

  // The regression: the timer stopped as soon as the turn was read, so a
  // session you glanced at and never answered never came back to you.
  it('lists a session whose turn ended thirty minutes ago though it was read, dated from the turn', () => {
    const view = composeInbox(
      sources({ sessions: [atPrompt('s1', 31), atPrompt('s2', 29)] }),
      [],
      NOW,
    );
    expect(view.open).toHaveLength(1);
    expect(view.open[0]).toMatchObject({
      kind: 'unattended',
      key: 'unattended:s1:turn:7',
      since: at(31),
    });
  });

  it('keeps the same occurrence when the turn is read, so a Done on it holds', () => {
    const done = [mark('unattended:s1:turn:7', 'done')];
    const unread = atPrompt('s1', 40, { state: 'ready-for-review', unreadReport: 'turn:7' });
    expect(composeInbox(sources({ sessions: [unread] }), done, NOW).open).toEqual([]);
    expect(composeInbox(sources({ sessions: [atPrompt('s1', 40)] }), done, NOW).open).toEqual([]);
  });

  // The regression: a stopped session has no agent to answer, and was listed
  // until marked Done, every stopped session at once after the backfill.
  it('leaves out a session that went back to work, was stopped, or is being deleted', () => {
    const view = composeInbox(
      sources({
        sessions: [
          atPrompt('s-work', 60, { state: 'working' }),
          atPrompt('s-stopped', 60, { stoppedAt: at(50) }),
          atPrompt('s-close', 60, {
            closeRequest: { requestedAt: at(1), acceptUnpushedWork: false },
          }),
        ],
      }),
      [],
      NOW,
    );
    expect(view.open).toEqual([]);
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

/**
 * What a browser notification tells: each new wait or notice once, nothing
 * that was already waiting when the console opened, and a session that
 * blocks again after it moved on as new.
 */
describe('the new session items since the last look', () => {
  it('tells nothing on the first look, and remembers what was there', () => {
    const { fresh, seen } = newSessionItems(null, sessionItems([session('a')]));
    expect(fresh).toEqual([]);
    expect(seen.has(sessionItemKey(session('a')))).toBe(true);
  });

  it('tells a session that comes to wait, once', () => {
    const first = newSessionItems(null, sessionItems([session('a', { state: 'working' })]));
    const second = newSessionItems(first.seen, sessionItems([session('a')]));
    expect(second.fresh.map((item) => item.key)).toEqual([sessionItemKey(session('a'))]);
    const third = newSessionItems(second.seen, sessionItems([session('a')]));
    expect(third.fresh).toEqual([]);
  });

  it('tells a new wait on the same session as new', () => {
    const before = newSessionItems(null, sessionItems([session('a', { observedSince: at(30) })]));
    const after = newSessionItems(
      before.seen,
      sessionItems([session('a', { observedSince: at(1) })]),
    );
    expect(after.fresh).toHaveLength(1);
  });

  it('leaves out a session that is not waiting', () => {
    expect(sessionItems([session('a', { state: 'working' })])).toEqual([]);
  });
});
