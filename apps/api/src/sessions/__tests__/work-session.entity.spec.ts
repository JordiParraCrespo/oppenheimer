import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { SessionCheckoutEntity } from '../domain/checkouts/session-checkout.entity';
import {
  checkoutDirectoryCandidates,
  checkoutDirectoryName,
  sessionBranchName,
} from '../domain/checkouts/session-layout.policy';
import { SessionAgentNotifiedDomainEvent } from '../domain/events/session-agent-notified.domain-event';
import { SessionStateChangedDomainEvent } from '../domain/events/session-state-changed.domain-event';
import { SessionTurnChangedDomainEvent } from '../domain/events/session-turn-changed.domain-event';
import { SessionUpdatedDomainEvent } from '../domain/events/session-updated.domain-event';
import { SessionWakeRequestedDomainEvent } from '../domain/events/session-wake-requested.domain-event';
import { mintSessionSlug, SESSION_SLUG_PATTERN } from '../domain/naming/session-slug.policy';
import { SESSION_EVENT_KINDS } from '../domain/session-state.policy';
import { WorkSessionEntity } from '../domain/work-session.entity';
import { storedSession } from './session-rows.spec-support';

/**
 * The aggregate's invariants, and the two naming rules that are functions of rows
 * rather than of the filesystem.
 */

let nextSeq = 0;
function entry(kind: string, payload: unknown = {}) {
  nextSeq += 1;
  return { seq: nextSeq, kind, payload, occurredAt: new Date(2026, 8, 19, 12, nextSeq) };
}

function session(overrides: Partial<Parameters<typeof WorkSessionEntity.request>[0]> = {}) {
  return WorkSessionEntity.request({
    organizationId: testId('org-acme'),
    projectId: testId('project-1'),
    createdByUserId: testId('user-1'),
    hostId: testId('host-1'),
    slug: 'bold-otter-3f9a7k',
    agent: 'claude-code',
    ...overrides,
  });
}

function checkout(work: WorkSessionEntity, directoryName: string, githubRepoId = '1') {
  return SessionCheckoutEntity.createNew({
    organizationId: work.organizationId,
    sessionId: work.id,
    installationId: 'installation-1',
    githubRepoId,
    repositoryFullName: `acme/${directoryName}`,
    directoryName,
    baseBranch: 'main',
    branch: sessionBranchName(work.slug),
  });
}

describe('a requested session', () => {
  it('starts with the slug as its name, and owes its host a job', () => {
    const work = session();
    expect(work.name).toBe('bold-otter-3f9a7k');
    expect(work.nameSource).toBeNull();
    expect(work.state).toBe('starting');
    expect(work.domainEvents).toHaveLength(1);
  });

  it('takes a name the caller typed, and marks it as a person’s', () => {
    const work = session({ name: 'Fix the wallet list' });
    expect(work.name).toBe('Fix the wallet list');
    expect(work.nameSource).toBe('user');
  });

  it('refuses a slug that is not a directory name', () => {
    // An invalid slug is not a display problem a client could work around: it is a
    // path and a git ref that cannot be created.
    expect(() => session({ slug: 'Not A Slug' })).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
    );
  });
});

describe('where a session runs', () => {
  it('is a worktree unless it names a folder on the host', () => {
    const work = session();
    expect(work.place).toBe('worktree');
    expect(work.folderPath).toBeNull();
  });

  it('runs in the folder it names, and is nobody’s worktree', () => {
    const work = session({ place: 'folder', folder: '/home/jordi/notes' });
    expect(work.place).toBe('folder');
    expect(work.folderPath).toBe('/home/jordi/notes');
    expect(work.branch).toBeNull();
  });

  it('refuses a checkout in a folder session: the folder is the person’s', () => {
    const work = session({ place: 'folder', folder: '/home/jordi/notes' });
    expect(() => work.attachCheckout(checkout(work, 'xrp-mobile'))).toThrow(
      expect.objectContaining({
        code: 'GENERIC.ARGUMENT_INVALID',
        message: expect.stringMatching(/no checkouts/),
      }),
    );
    expect(work.checkouts).toEqual([]);
  });

  it('holds its place as the stored fact it is', () => {
    const props = session().getProps();
    const stored = WorkSessionEntity.create({
      id: testId('session-1'),
      props: { ...props, place: 'folder', folderPath: '/srv' },
    });
    expect(stored.place).toBe('folder');
    expect(WorkSessionEntity.create({ id: testId('session-2'), props }).place).toBe('worktree');
  });
});

describe('recordEvents is the only mutator of the fold', () => {
  it('raises a state-changed event only on a real transition', () => {
    const work = session();
    work.clearEvents();
    const stateChanges = () =>
      work.domainEvents.filter((event) => event instanceof SessionStateChangedDomainEvent);

    work.recordEvents([entry(SESSION_EVENT_KINDS.REQUESTED)]);
    expect(stateChanges()).toHaveLength(0);

    work.recordEvents([entry(SESSION_EVENT_KINDS.STARTED)]);
    expect(stateChanges()).toHaveLength(1);

    // A second start is the same state: nothing changed, so nobody is owed a
    // notification.
    work.recordEvents([entry(SESSION_EVENT_KINDS.STARTED)]);
    expect(stateChanges()).toHaveLength(1);
  });

  /**
   * The console's feed is woken by this one event, so every write that lands
   * an entry must raise it, a stop or a rename as much as a transition, and
   * a batch raises it once rather than once per entry.
   */
  it('raises one updated event per write, whatever the entries were', () => {
    const work = session();
    work.clearEvents();
    const updates = () =>
      work.domainEvents.filter((event) => event instanceof SessionUpdatedDomainEvent);

    work.recordEvents([entry(SESSION_EVENT_KINDS.REQUESTED), entry(SESSION_EVENT_KINDS.STOPPED)]);
    expect(updates()).toHaveLength(1);
    expect(updates()[0]).toMatchObject({ aggregateId: work.id, origin: work.origin });

    work.clearEvents();
    work.recordEvents([entry(SESSION_EVENT_KINDS.STOPPED)]);
    expect(updates()).toHaveLength(1);
  });

  it('replays a log onto the aggregate exactly as the pure fold would', () => {
    const work = session();
    work.recordEvents([
      entry(SESSION_EVENT_KINDS.REQUESTED),
      entry(SESSION_EVENT_KINDS.STARTED, { agentSessionId: 'agent-3' }),
      entry(SESSION_EVENT_KINDS.STOPPED),
    ]);
    expect(work.state).toBe('open');
    expect(work.agentSessionId).toBe('agent-3');
    expect(work.stoppedAt).not.toBeNull();
  });

  it('says why it cannot take input: closed is final and resolved, stopped has no window', () => {
    const open = session();
    open.recordEvents([entry(SESSION_EVENT_KINDS.STARTED)]);
    expect(open.inputRefusal).toBeNull();

    const stopped = session();
    stopped.recordEvents([entry(SESSION_EVENT_KINDS.STARTED), entry(SESSION_EVENT_KINDS.STOPPED)]);
    expect(stopped.inputRefusal?.code).toBe('SESSIONS_014');

    const closed = session();
    closed.recordEvents([entry(SESSION_EVENT_KINDS.STARTED), entry(SESSION_EVENT_KINDS.CLOSED)]);
    expect(closed.inputRefusal?.code).toBe('SESSIONS_005');
    expect(closed.group(new Date())).toBe('resolved');
  });
});

describe('the checkouts the aggregate holds', () => {
  it('takes its working directory from the log', () => {
    const work = session();
    const first = checkout(work, 'xrp-mobile', '1');
    work.attachCheckout(first);

    work.recordEvents([entry(SESSION_EVENT_KINDS.CWD_SET, { checkoutId: first.id })]);
    expect(work.cwdCheckoutId).toBe(first.id);
  });

  it('steps the agent out of a checkout the log retires', () => {
    const work = session();
    const first = checkout(work, 'xrp-mobile', '1');
    work.attachCheckout(first);
    work.recordEvents([entry(SESSION_EVENT_KINDS.CWD_SET, { checkoutId: first.id })]);

    work.recordEvents([entry(SESSION_EVENT_KINDS.CHECKOUT_REMOVED, { checkoutId: first.id })]);

    expect(work.cwdCheckoutId).toBeNull();
    expect(work.liveCheckouts).toHaveLength(0);
    // The row stays, which is what keeps the directory name out of circulation.
    expect(work.checkouts).toHaveLength(1);
    expect(work.usedDirectoryNames).toEqual(['xrp-mobile']);
  });

  it('leaves the agent where it is when another checkout is retired', () => {
    const work = session();
    const first = checkout(work, 'xrp-mobile', '1');
    const second = checkout(work, 'design-system', '2');
    work.attachCheckout(first);
    work.attachCheckout(second);
    work.recordEvents([entry(SESSION_EVENT_KINDS.CWD_SET, { checkoutId: first.id })]);

    work.recordEvents([entry(SESSION_EVENT_KINDS.CHECKOUT_REMOVED, { checkoutId: second.id })]);

    expect(work.cwdCheckoutId).toBe(first.id);
  });
});

describe('the two derived names', () => {
  it('builds a branch from the session’s slug alone', () => {
    // The slug is unique in the workspace, so the branch is self-identifying and
    // collision-free by construction; no project in it, so a move renames nothing.
    expect(sessionBranchName('bold-otter-3f9a7k')).toBe('oppenheimer/bold-otter-3f9a7k');
  });

  it('derives every directory candidate from the repository', () => {
    expect(checkoutDirectoryCandidates('acme/xrp-mobile', '821374923')).toEqual([
      'xrp-mobile',
      'acme--xrp-mobile',
      'acme--xrp-mobile-821374923',
    ]);
  });

  it('never reuses a directory name inside a session, retired ones included', () => {
    expect(checkoutDirectoryName('other/xrp-mobile', '99', ['xrp-mobile'])).toBe(
      'other--xrp-mobile',
    );
    expect(
      checkoutDirectoryName('other/xrp-mobile', '99', ['xrp-mobile', 'other--xrp-mobile']),
    ).toBe('other--xrp-mobile-99');
  });

  it('runs out rather than recycling the last candidate', () => {
    // A session that added, retired and re-added the same repository through all
    // three names has no name left.
    expect(
      checkoutDirectoryName('other/xrp-mobile', '99', [
        'xrp-mobile',
        'other--xrp-mobile',
        'other--xrp-mobile-99',
      ]),
    ).toBeNull();
  });
});

describe('the minted slug', () => {
  it('is <adjective>-<noun>-<6 base36>, every time', () => {
    for (let index = 0; index < 200; index += 1) {
      expect(mintSessionSlug()).toMatch(SESSION_SLUG_PATTERN);
    }
  });

  it('does not repeat itself over a run of mints', () => {
    const minted = new Set(Array.from({ length: 500 }, () => mintSessionSlug()));
    expect(minted.size).toBeGreaterThan(495);
  });
});

describe('a moved session', () => {
  it('is listed under the project the log moved it to', () => {
    // A project is metadata: nothing on disk names it, so this is the whole move.
    const work = session();

    work.recordEvents([entry(SESSION_EVENT_KINDS.MOVED, { from: 'project-1', to: 'project-2' })]);

    expect(work.projectId).toBe('project-2');
  });

  it('reports the branch its checkouts recorded, or none before it has one', () => {
    const work = session();
    expect(work.branch).toBeNull();

    work.attachCheckout(checkout(work, 'xrp-mobile'));

    expect(work.branch).toBe(`oppenheimer/${work.slug}`);
  });

  it('ignores a move that names no project', () => {
    const work = session();

    work.recordEvents([entry(SESSION_EVENT_KINDS.MOVED, { from: 'project-1' })]);

    expect(work.projectId).toBe('project-1');
  });
});

describe('the place', () => {
  it('takes a folder only with the folder place, and the folder place only with a folder', () => {
    expect(() => session({ folder: '/home/jordi/notes' })).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
    );
    expect(() => session({ place: 'folder' })).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
    );
    expect(() => session({ place: 'cloud', folder: '/home/jordi/notes' })).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
    );
  });
});

describe('how the removal of its host leaves a session', () => {
  const at = new Date('2026-12-01T00:00:00Z');
  const closeRequest = { requestedAt: at, acceptUnpushedWork: false };

  // What breaks this: a failed session stopped again, which moves its activity and
  // brings back an Inbox reminder the person had put away.
  it.each([
    ['starting', {}, SESSION_EVENT_KINDS.STOPPED],
    ['open', {}, SESSION_EVENT_KINDS.STOPPED],
    ['open', { stoppedAt: at }, null],
    ['failed', {}, null],
    ['open', { closeRequest }, SESSION_EVENT_KINDS.CLOSED],
    ['open', { closeRequest, stoppedAt: at }, SESSION_EVENT_KINDS.CLOSED],
    ['failed', { closeRequest }, SESSION_EVENT_KINDS.CLOSED],
    ['resolved', { closeRequest }, null],
  ] as const)('%s, %o: %s', (state, rest, end) => {
    expect(storedSession(testId('s1'), { state, ...rest }).endWithoutItsHost).toBe(end);
  });
});

describe('a cloud session', () => {
  it('is in the cloud place, and names its Claude Code session once the host started it', () => {
    const session = WorkSessionEntity.request({
      organizationId: testId('org-acme'),
      projectId: testId('project-1'),
      createdByUserId: testId('user-1'),
      hostId: testId('host-1'),
      slug: 'bold-otter-3f9a7k',
      agent: 'claude-code',
      place: 'cloud',
    });
    expect(session.place).toBe('cloud');
    expect(session.cloudSessionId).toBeNull();

    session.recordEvents([
      {
        seq: 1,
        kind: SESSION_EVENT_KINDS.STARTED,
        payload: { agentSessionId: 'session_014a8EH8DJs95X1iK8ZH9Y82', checkouts: [] },
        occurredAt: new Date(),
      },
    ]);
    expect(session.cloudSessionId).toBe('session_014a8EH8DJs95X1iK8ZH9Y82');
  });

  // An older Codex session names a task with a page of its own; a cloud
  // thread's web address is not known, so it opens Codex rather than a dead
  // tasks/<thread> link.
  it.each([
    ['task_e_6823abc', 'https://chatgpt.com/codex/tasks/task_e_6823abc'],
    ['019a2b3c-thread', 'https://chatgpt.com/codex'],
  ])('links a Codex cloud session started as %s to %s', (agentSessionId, url) => {
    const codex = session({ place: 'cloud', agent: 'codex' });
    codex.recordEvents([
      {
        seq: 1,
        kind: SESSION_EVENT_KINDS.STARTED,
        payload: { agentSessionId, checkouts: [] },
        occurredAt: new Date(),
      },
    ]);
    expect(codex.vendorUrl).toBe(url);
  });
});

describe('input to a cloud session', () => {
  it('is refused: it has no terminal on its host, and is answered on claude.ai', () => {
    const cloud = session({ place: 'cloud' });
    cloud.recordEvents([
      {
        seq: 1,
        kind: SESSION_EVENT_KINDS.STARTED,
        payload: { agentSessionId: 'session_014a8EH8DJs95X1iK8ZH9Y82', checkouts: [] },
        occurredAt: new Date(),
      },
    ]);
    expect(cloud.inputRefusal?.code).toBe('SESSIONS_038');
    expect(session().inputRefusal).toBeNull();
  });
});

describe('a wake the agent asked for', () => {
  // The regression: a `wake.requested` folded like any other entry, raising
  // nothing, so no job was ever staged and the agent slept for good.
  it('raises the wake with its time and words, and nothing for one it cannot read', () => {
    const work = session();
    work.recordEvents([
      entry(SESSION_EVENT_KINDS.STARTED),
      entry(SESSION_EVENT_KINDS.WAKE_REQUESTED, {
        id: 'w1',
        at: '2026-11-02T21:00:00.000Z',
        text: 'Check whether the deploy finished.',
      }),
      entry(SESSION_EVENT_KINDS.WAKE_REQUESTED, { id: 'w2', at: 'tomorrow', text: 'x' }),
    ]);
    const wakes = work.domainEvents.filter(
      (event) => event instanceof SessionWakeRequestedDomainEvent,
    );
    expect(wakes).toEqual([
      expect.objectContaining({
        aggregateId: work.id,
        organizationId: 'org-acme',
        wakeId: 'w1',
        at: '2026-11-02T21:00:00.000Z',
        text: 'Check whether the deploy finished.',
      }),
    ]);
  });
});

describe('a notice its agent sent', () => {
  const notified = (work: WorkSessionEntity) =>
    work.domainEvents.filter((event) => event instanceof SessionAgentNotifiedDomainEvent);

  // Bots that follow the session hear it by this event.
  it('is announced once, by the id the entry carried and never its words', () => {
    const work = session();
    work.recordEvents([entry(SESSION_EVENT_KINDS.STARTED)]);
    work.recordEvents([
      entry(SESSION_EVENT_KINDS.AGENT_NOTIFIED, { id: 'n-1', text: 'Need a key' }),
    ]);
    expect(notified(work)).toEqual([expect.objectContaining({ noticeId: 'n-1' })]);
    expect(JSON.stringify(notified(work))).not.toContain('Need a key');
  });

  // The regression: a malformed entry, which leaves the last notice in the
  // fold, announcing that older notice a second time.
  it('is not announced for a malformed entry, nor once the session is closed', () => {
    const work = session();
    work.recordEvents([entry(SESSION_EVENT_KINDS.STARTED)]);
    work.recordEvents([entry(SESSION_EVENT_KINDS.AGENT_NOTIFIED, { id: 'n-1', text: 'One' })]);
    work.clearEvents();
    work.recordEvents([entry(SESSION_EVENT_KINDS.AGENT_NOTIFIED, { text: 'no id' })]);
    expect(notified(work)).toHaveLength(0);
    work.recordEvents([entry(SESSION_EVENT_KINDS.CLOSED)]);
    work.recordEvents([entry(SESSION_EVENT_KINDS.AGENT_NOTIFIED, { id: 'n-2', text: 'Late' })]);
    expect(notified(work)).toHaveLength(0);
  });
});

describe('an agent that asks for the person', () => {
  const asked = (work: WorkSessionEntity) =>
    work.domainEvents.filter(
      (event) => event instanceof SessionTurnChangedDomainEvent && event.to === 'requires_action',
    ).length;
  const blocked = () => entry(SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'blocked' });

  // The bots that follow a session are woken by the turn. They were woken by the
  // first report, which the sidebar does not take as waiting on anyone.
  it('asks once its host has reported the block twice', () => {
    const work = session();
    work.recordEvents([entry(SESSION_EVENT_KINDS.PROMPT_FIRST, { text: 'Audit' })]);
    work.recordEvents([blocked()]);
    expect(asked(work)).toBe(0);
    work.recordEvents([blocked()]);
    expect(asked(work)).toBe(1);
  });

  // A vendor's word on its own session is no guess, and comes once a minute.
  it('asks at once when a cloud session’s vendor says so', () => {
    const work = WorkSessionEntity.create({
      id: testId('session-1'),
      props: { ...session().getProps(), place: 'cloud', hostId: null },
    });
    work.recordEvents([entry(SESSION_EVENT_KINDS.PROMPT_FIRST, { text: 'Audit' })]);
    work.recordEvents([blocked()]);
    expect(asked(work)).toBe(1);
  });
});
