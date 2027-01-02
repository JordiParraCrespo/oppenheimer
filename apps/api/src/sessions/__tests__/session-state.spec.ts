import { describe, expect, it } from 'vitest';
import {
  foldSessionEvent,
  foldSessionLog,
  INITIAL_SESSION_FOLD,
  launchPermissionFor,
  SESSION_EVENT_KINDS,
  type SessionFold,
  type SessionLogEntry,
} from '../domain/session-state.policy';

/**
 * The fold is the design: `work_session`'s columns are a projection of the log, and
 * the property that makes that claim true is that **replaying any log rebuilds the
 * row**. If a column could ever be written another way, a replay would disagree with
 * it and the log would stop being the truth.
 *
 * So the tests here are mostly properties over generated sequences rather than
 * hand-written transitions: the interesting failures are the orders nobody thought
 * to write down.
 */

let seq = 0;
function entry(
  kind: string,
  payload: unknown = {},
  at = new Date(2026, 8, 19, 12, seq),
): SessionLogEntry {
  seq += 1;
  return { seq, kind, payload, occurredAt: at };
}

const KINDS = Object.values(SESSION_EVENT_KINDS);

/** A deterministic pseudo-random log, so a failure is reproducible from its seed. */
function generateLog(seed: number, length: number): SessionLogEntry[] {
  let state = seed;
  const next = () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state;
  };
  const payloadOf = (kind: (typeof KINDS)[number]) => {
    switch (kind) {
      case SESSION_EVENT_KINDS.NAMED:
        return { name: `name-${next() % 100}`, source: next() % 2 === 0 ? 'user' : 'model' };
      case SESSION_EVENT_KINDS.CLOSE_REQUESTED:
        return { acceptUnpushedWork: next() % 2 === 0 };
      case SESSION_EVENT_KINDS.COMMAND_FAILED:
        return { command: next() % 2 === 0 ? 'session.close' : 'session.stop', code: 'GIT_003' };
      default:
        return { agentSessionId: `agent-${next() % 10}` };
    }
  };
  return Array.from({ length }, () => {
    const kind = KINDS[next() % KINDS.length];
    return entry(kind, payloadOf(kind));
  });
}

describe('the session fold', () => {
  it('starts a requested session as starting', () => {
    const fold = foldSessionLog([entry(SESSION_EVENT_KINDS.REQUESTED)]);
    expect(fold.state).toBe('starting');
    expect(fold.lastEventAt).not.toBeNull();
  });

  it('opens on the runner’s start and carries the agent’s own session id', () => {
    const fold = foldSessionLog([
      entry(SESSION_EVENT_KINDS.REQUESTED),
      entry(SESSION_EVENT_KINDS.STARTED, { agentSessionId: 'agent-7' }),
    ]);
    expect(fold.state).toBe('open');
    expect(fold.agentSessionId).toBe('agent-7');
    expect(fold.stateSeq).toBe(1);
  });

  it('leaves the lifecycle alone when a session is stopped', () => {
    const fold = foldSessionLog([
      entry(SESSION_EVENT_KINDS.REQUESTED),
      entry(SESSION_EVENT_KINDS.STARTED),
      entry(SESSION_EVENT_KINDS.STOPPED),
    ]);
    expect(fold.state).toBe('open');
    expect(fold.stoppedAt).not.toBeNull();
  });

  it('clears the stop when the session starts again', () => {
    const fold = foldSessionLog([
      entry(SESSION_EVENT_KINDS.STARTED),
      entry(SESSION_EVENT_KINDS.STOPPED),
      entry(SESSION_EVENT_KINDS.RESTARTED),
    ]);
    expect(fold.stoppedAt).toBeNull();
    expect(fold.state).toBe('open');
  });

  it('treats a restart request as a request, not an outcome', () => {
    // The control plane must not claim `open` before a host has built anything.
    const fold = foldSessionLog([
      entry(SESSION_EVENT_KINDS.REQUESTED),
      entry(SESSION_EVENT_KINDS.RESTART_REQUESTED),
    ]);
    expect(fold.state).toBe('starting');
  });

  it('starts a failed session again on a retry request, and nothing else', () => {
    // Regression: Try again under "The session did not start" left the row
    // failed, so the start pane never showed the new attempt.
    const retried = foldSessionLog([
      entry(SESSION_EVENT_KINDS.REQUESTED),
      entry(SESSION_EVENT_KINDS.FAILED),
      entry(SESSION_EVENT_KINDS.RETRY_REQUESTED),
    ]);
    expect(retried.state).toBe('starting');
    const open = foldSessionLog([
      entry(SESSION_EVENT_KINDS.REQUESTED),
      entry(SESSION_EVENT_KINDS.STARTED),
      entry(SESSION_EVENT_KINDS.RETRY_REQUESTED),
    ]);
    expect(open.state).toBe('open');
  });

  it('never leaves resolved, whatever arrives afterwards', () => {
    // The row is a permanent tombstone: a late or replayed `session.started` from a
    // runner that has not heard about the close cannot bring the session back.
    const fold = foldSessionLog([
      entry(SESSION_EVENT_KINDS.STARTED),
      entry(SESSION_EVENT_KINDS.CLOSED),
      entry(SESSION_EVENT_KINDS.STARTED),
      entry(SESSION_EVENT_KINDS.RESTARTED),
      entry(SESSION_EVENT_KINDS.FAILED),
    ]);
    expect(fold.state).toBe('resolved');
  });

  it.each([
    // A derived title never overwrites a name a person typed, whichever derives it.
    ['user', 'model', 'user'],
    ['user', 'prompt', 'user'],
    ['user', 'conversation', 'user'],
    // A person may always rename over a derived title.
    ['model', 'user', 'user'],
    ['conversation', 'user', 'user'],
    // A name taken from the prompt's own words is recorded as such.
    [null, 'prompt', 'prompt'],
    // The conversation's title replaces the first prompt's...
    ['model', 'conversation', 'conversation'],
    ['prompt', 'conversation', 'conversation'],
    // ...and a first-prompt title arriving late does not put the older one back.
    ['conversation', 'model', 'conversation'],
  ] as const)('names: %s then %s keeps the name from %s', (first, second, kept) => {
    const names = {
      user: 'Fix the wallet list',
      model: 'Wallet empty state',
      prompt: 'Wallet list empty state',
      conversation: 'Wallet list empty on mobile',
    };
    const named = (source: keyof typeof names) =>
      entry(SESSION_EVENT_KINDS.NAMED, { name: names[source], source });
    const fold = foldSessionLog([...(first ? [named(first)] : []), named(second)]);
    expect(fold.name).toBe(names[kept]);
    expect(fold.nameSource).toBe(kept);
  });

  it('hides and shows the session with the last visibility entry, through a close, and ignores a malformed one', () => {
    expect(foldSessionLog([entry(SESSION_EVENT_KINDS.REQUESTED)]).hidden).toBe(false);
    const hidden = foldSessionLog([
      entry(SESSION_EVENT_KINDS.REQUESTED),
      entry(SESSION_EVENT_KINDS.VISIBILITY_SET, { hidden: true }),
      entry(SESSION_EVENT_KINDS.VISIBILITY_SET, { hidden: 'no' }),
      entry(SESSION_EVENT_KINDS.CLOSED),
    ]);
    expect(hidden.hidden).toBe(true);
    expect(
      foldSessionEvent(hidden, entry(SESSION_EVENT_KINDS.VISIBILITY_SET, { hidden: false })).hidden,
    ).toBe(false);
  });

  it('moves the session with the last moved event, and leaves the row’s project alone otherwise', () => {
    expect(foldSessionLog([entry(SESSION_EVENT_KINDS.REQUESTED)]).projectId).toBeNull();
    const moved = foldSessionLog([
      entry(SESSION_EVENT_KINDS.REQUESTED),
      entry(SESSION_EVENT_KINDS.MOVED, { projectId: 'p-2', fromProjectId: 'p-1' }),
      entry(SESSION_EVENT_KINDS.MOVED, { from: 'p-2', to: 'p-3' }),
      entry(SESSION_EVENT_KINDS.MOVED, {}),
    ]);
    expect(moved.projectId).toBe('p-3');
    // A resolved session is a tombstone and stays where it ended: the close keeps
    // its project, and a later move does not retarget it.
    const closed = foldSessionLog([
      entry(SESSION_EVENT_KINDS.REQUESTED),
      entry(SESSION_EVENT_KINDS.MOVED, { to: 'project-1' }),
      entry(SESSION_EVENT_KINDS.CLOSED),
      entry(SESSION_EVENT_KINDS.MOVED, { from: 'project-1', to: 'project-2' }),
    ]);
    expect(closed.projectId).toBe('project-1');
  });

  it('keeps an unknown kind in the log and advances nothing but the clock', () => {
    // A runner newer than this control plane may log something it has never heard
    // of, and the log has to keep it rather than refuse the batch.
    const before = foldSessionLog([entry(SESSION_EVENT_KINDS.STARTED)]);
    const after = foldSessionEvent(before, entry('agent.thought_about_it'));
    expect(after.state).toBe(before.state);
    expect(after.stateSeq).toBe(before.stateSeq);
    expect(after.lastEventAt).not.toBe(before.lastEventAt);
  });
});

describe('the fold as a property', () => {
  it('is a left fold: replaying from a stored row equals replaying from the start', () => {
    // This is what "the row is the fold" means operationally. Appending to a row
    // read out of the database has to land where a full replay would.
    for (let seed = 1; seed <= 40; seed += 1) {
      const log = generateLog(seed, 24);
      const split = 9;
      const resumed = foldSessionLog(log.slice(split), foldSessionLog(log.slice(0, split)));
      expect(resumed).toEqual(foldSessionLog(log));
    }
  });

  it('only ever reaches a state the stored vocabulary has', () => {
    // `done` and `unknown` are agent observations. Folding one of them onto
    // `SessionState` was the error an earlier draft made.
    for (let seed = 1; seed <= 40; seed += 1) {
      const fold: SessionFold = foldSessionLog(generateLog(seed, 24));
      expect(['starting', 'open', 'failed', 'resolved']).toContain(fold.state);
    }
  });

  it('advances stateSeq exactly as often as the state changes', () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const log = generateLog(seed, 24);
      let changes = 0;
      let current = INITIAL_SESSION_FOLD;
      for (const event of log) {
        const next = foldSessionEvent(current, event);
        if (next.state !== current.state) changes += 1;
        current = next;
      }
      expect(current.stateSeq).toBe(changes);
    }
  });
});

/** What the API stopped and no host was seen to stop, and what brings such a session back. */
describe('the stop the fold keeps owed', () => {
  const stopped = () => entry(SESSION_EVENT_KINDS.STOPPED, { requestedBy: 'api', owed: true });
  const requested = () => entry(SESSION_EVENT_KINDS.REQUESTED);
  const started = () => entry(SESSION_EVENT_KINDS.STARTED);

  it('owes the API’s stop until the host is seen without the session', () => {
    const owed = foldSessionLog([requested(), started(), stopped()]);
    expect(owed.stopOwedSince).toEqual(owed.stoppedAt);

    const confirmed = foldSessionLog([entry(SESSION_EVENT_KINDS.STOP_CONFIRMED)], owed);
    expect(confirmed.stopOwedSince).toBeNull();
    expect(confirmed.stoppedAt).toEqual(owed.stoppedAt);
  });

  it('owes nothing for a stop the host itself reported', () => {
    const fold = foldSessionLog([
      requested(),
      started(),
      entry(SESSION_EVENT_KINDS.STOPPED, { source: 'host' }),
    ]);
    expect(fold.stoppedAt).not.toBeNull();
    expect(fold.stopOwedSince).toBeNull();
  });

  it('keeps a session stopped when its host says it started before the stop reached it', () => {
    const fold = foldSessionLog([requested(), stopped(), started()]);
    expect(fold.state).toBe('open');
    expect(fold.stoppedAt).not.toBeNull();
    expect(fold.stopOwedSince).not.toBeNull();
  });

  it('launches a session stopped before it started once a restart is asked for', () => {
    const asked = foldSessionLog([
      requested(),
      stopped(),
      entry(SESSION_EVENT_KINDS.RESTART_REQUESTED),
    ]);
    // `starting` and not stopped is what the hello reconciliation launches.
    expect(asked).toMatchObject({ state: 'starting', stoppedAt: null, stopOwedSince: null });
  });

  it('opens on the host’s answer to a restart asked for after the stop', () => {
    const fold = foldSessionLog([
      requested(),
      started(),
      stopped(),
      entry(SESSION_EVENT_KINDS.RESTART_REQUESTED),
      entry(SESSION_EVENT_KINDS.RESTARTED),
    ]);
    expect(fold).toMatchObject({ state: 'open', stoppedAt: null, stopOwedSince: null });
  });

  it('lets a failed start be tried again after a stop', () => {
    const fold = foldSessionLog([
      requested(),
      stopped(),
      entry(SESSION_EVENT_KINDS.FAILED),
      entry(SESSION_EVENT_KINDS.RETRY_REQUESTED),
    ]);
    expect(fold).toMatchObject({ state: 'starting', stoppedAt: null, stopOwedSince: null });
  });

  it('is not sent for ever to a host that refuses it, unless it only came too early', () => {
    const refused = () => entry(SESSION_EVENT_KINDS.COMMAND_FAILED, { command: 'session.stop' });
    expect(foldSessionLog([requested(), started(), stopped(), refused()]).stopOwedSince).toBeNull();
    expect(foldSessionLog([requested(), stopped(), refused()]).stopOwedSince).not.toBeNull();
  });
});

/**
 * The close a session is owed: what the hello reconciliation sends again and the
 * console draws as deleting. A request, so it is owed until the host answers or the
 * person changes their mind.
 */
describe('the close the fold keeps owed', () => {
  const requested = (acceptUnpushedWork: boolean) =>
    entry(SESSION_EVENT_KINDS.CLOSE_REQUESTED, { acceptUnpushedWork });
  const refused = (command = 'session.close') =>
    entry(SESSION_EVENT_KINDS.COMMAND_FAILED, { command, code: 'GIT_003', detail: 'rejected' });
  const opened = () => [entry(SESSION_EVENT_KINDS.REQUESTED), entry(SESSION_EVENT_KINDS.STARTED)];

  it('owes a close from its request until the host closes it, with what it was asked with', () => {
    const asked = requested(true);
    const owed = foldSessionLog([...opened(), asked]);
    expect(owed.closeRequest).toEqual({ requestedAt: asked.occurredAt, acceptUnpushedWork: true });
    expect(owed.state).toBe('open');

    const closed = foldSessionLog([entry(SESSION_EVENT_KINDS.CLOSED)], owed);
    expect(closed.state).toBe('resolved');
    expect(closed.closeRequest).toBeNull();
  });

  it('reads anything but an explicit true as keeping unpushed work', () => {
    const fold = foldSessionLog([
      ...opened(),
      entry(SESSION_EVENT_KINDS.CLOSE_REQUESTED, { acceptUnpushedWork: 'yes' }),
    ]);
    expect(fold.closeRequest?.acceptUnpushedWork).toBe(false);
  });

  it('ends the close on the host’s refusal and keeps its code and words', () => {
    const fold = foldSessionLog([...opened(), requested(false), refused()]);
    expect(fold.closeRequest).toBeNull();
    expect(fold.closeRefusal).toEqual({ code: 'GIT_003', detail: 'rejected' });
    expect(fold.state).toBe('open');
  });

  it('ignores a refusal of any other command, and one with no close owed', () => {
    const other = foldSessionLog([...opened(), requested(false), refused('session.stop')]);
    expect(other.closeRequest).not.toBeNull();
    expect(other.closeRefusal).toBeNull();

    const late = foldSessionLog([...opened(), refused()]);
    expect(late.closeRefusal).toBeNull();
  });

  it('answers a refusal with a new request, which clears it', () => {
    const fold = foldSessionLog([...opened(), requested(false), refused(), requested(true)]);
    expect(fold.closeRefusal).toBeNull();
    expect(fold.closeRequest?.acceptUnpushedWork).toBe(true);
  });

  it('lets a restart request supersede an owed close and a refusal', () => {
    const owed = foldSessionLog([
      ...opened(),
      requested(false),
      entry(SESSION_EVENT_KINDS.RESTART_REQUESTED),
    ]);
    expect(owed.closeRequest).toBeNull();
    // A refusal arriving after the restart refuses nothing anybody still wants.
    expect(foldSessionLog([refused()], owed).closeRefusal).toBeNull();
  });

  it('owes nothing on a resolved session', () => {
    const fold = foldSessionLog([...opened(), entry(SESSION_EVENT_KINDS.CLOSED), requested(true)]);
    expect(fold.closeRequest).toBeNull();
  });

  it('holds a refusal to the wire’s bounds', () => {
    const fold = foldSessionLog([
      ...opened(),
      requested(false),
      entry(SESSION_EVENT_KINDS.COMMAND_FAILED, {
        command: 'session.close',
        code: 'X'.repeat(40),
        detail: 'y'.repeat(600),
      }),
    ]);
    expect(fold.closeRefusal?.code).toHaveLength(32);
    expect(fold.closeRefusal?.detail).toHaveLength(500);
  });
});

/**
 * The launch options: the property that matters is the one every other column
 * here has, that the log alone rebuilds them.
 */
describe('the launch the fold projects', () => {
  it('takes the launch from the request that stated it', () => {
    const fold = foldSessionEvent(
      INITIAL_SESSION_FOLD,
      entry(SESSION_EVENT_KINDS.REQUESTED, {
        launch: { model: 'opus', permission: 'auto', effort: 'high' },
      }),
    );

    expect(fold.launch).toEqual({
      model: 'opus',
      permission: 'auto',
      effort: 'high',
      environment: null,
      teleport: null,
      remoteProject: null,
    });
    // The request is also what starts the session, and stating a launch must not
    // have cost it that.
    expect(fold.state).toBe('starting');
  });

  it('reads a request with no launch as the level that asks', () => {
    const fold = foldSessionEvent(INITIAL_SESSION_FOLD, entry(SESSION_EVENT_KINDS.REQUESTED, {}));

    expect(fold.launch).toEqual({
      model: null,
      permission: 'ask',
      effort: null,
      environment: null,
      teleport: null,
      remoteProject: null,
    });
  });

  // A Codex cloud session's environment is part of the launch, so a create
  // sent again after a reconnect starts the task where the person picked.
  it('takes a Codex cloud environment from the request', () => {
    const fold = foldSessionEvent(
      INITIAL_SESSION_FOLD,
      entry(SESSION_EVENT_KINDS.REQUESTED, {
        agent: 'codex',
        launch: { environment: 'e_6845a1b2c3d4' },
      }),
    );

    expect(fold.launch.environment).toBe('e_6845a1b2c3d4');
  });

  // The cloud session a worktree session continues is part of the launch, so a
  // create sent again after a reconnect continues it instead of starting empty.
  it('takes the cloud session a request continues', () => {
    const fold = foldSessionEvent(
      INITIAL_SESSION_FOLD,
      entry(SESSION_EVENT_KINDS.REQUESTED, {
        agent: 'claude-code',
        launch: { permission: 'auto', teleport: 'session_01KpKLr7hb6j4zoBFARRi2ZM' },
      }),
    );

    expect(fold.launch.teleport).toBe('session_01KpKLr7hb6j4zoBFARRi2ZM');
  });

  it('refuses a permission level outside the union rather than storing it', () => {
    const fold = foldSessionEvent(
      INITIAL_SESSION_FOLD,
      entry(SESSION_EVENT_KINDS.REQUESTED, {
        launch: { permission: 'root', effort: 'ludicrous' },
      }),
    );

    // `ask` is the safe reading of "unknown": the alternative is a session that
    // asks for nothing, which is not a thing an unreadable log should produce.
    expect(fold.launch.permission).toBe('ask');
    expect(fold.launch.effort).toBeNull();
  });

  it('records no level for a blank terminal, whatever the request carried', () => {
    const fold = foldSessionEvent(
      INITIAL_SESSION_FOLD,
      entry(SESSION_EVENT_KINDS.REQUESTED, {
        agent: 'shell',
        launch: { permission: 'full' },
      }),
    );

    // A level carried over from the last agent the composer had picked means
    // nothing on a shell, and must not be read back as if it did.
    expect(fold.launch.permission).toBeNull();
  });

  it('survives every later entry, because only the request states it', () => {
    const fold = foldSessionLog([
      entry(SESSION_EVENT_KINDS.REQUESTED, {
        launch: { model: 'sonnet', permission: 'full', effort: 'max' },
      }),
      entry(SESSION_EVENT_KINDS.STARTED, { agentSessionId: 'agent-1' }),
      entry(SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'working' }),
      entry(SESSION_EVENT_KINDS.STOPPED),
    ]);

    expect(fold.launch).toEqual({
      model: 'sonnet',
      permission: 'full',
      effort: 'max',
      environment: null,
      teleport: null,
      remoteProject: null,
    });
  });
});

describe('launchPermissionFor', () => {
  it('keeps a level for an agent with approvals, and reads an absent one as ask', () => {
    expect(launchPermissionFor('opencode', 'auto')).toBe('auto');
    expect(launchPermissionFor('claude-code', undefined)).toBe('ask');
    expect(launchPermissionFor('codex', 'root')).toBe('ask');
  });

  it('gives the blank terminal no level at all', () => {
    expect(launchPermissionFor('shell', 'full')).toBeNull();
    expect(launchPermissionFor('shell', undefined)).toBeNull();
  });

  it('reads an agent this build does not know as one that asks', () => {
    expect(launchPermissionFor('devin', null)).toBe('ask');
    expect(launchPermissionFor(null, 'full')).toBe('full');
  });

  it('records no level for a vendor’s cloud agent, which runs under the vendor’s rules', () => {
    expect(launchPermissionFor('cursor', 'full')).toBeNull();
  });
});

/**
 * What the agent waits on the person for. The Inbox shows
 * it and answers it, so a decision the agent no longer waits on must never stay:
 * an answer typed into it would land on whatever the agent asks next.
 */
describe('the decision the fold keeps pending', () => {
  const question = {
    kind: 'question',
    id: 'toolu_01',
    questions: [
      {
        question: 'Which scope?',
        multiSelect: false,
        options: [{ label: 'Tokens' }, { label: 'Everything', description: 'All of it' }],
      },
    ],
  };
  const permission = {
    kind: 'permission',
    id: 'perm-abc',
    title: 'Do you want to proceed?',
    detail: 'Bash command\npnpm test',
    options: [{ label: 'Yes' }, { label: 'No' }],
  };
  const blockedOn = (decision: unknown) =>
    foldSessionLog([
      entry(SESSION_EVENT_KINDS.REQUESTED),
      entry(SESSION_EVENT_KINDS.STARTED),
      entry(SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'blocked' }),
      entry(SESSION_EVENT_KINDS.AGENT_DECISION, { decision }),
    ]);

  it('keeps the question the runner reported, absent texts read as null', () => {
    expect(blockedOn(question).pendingDecision).toEqual({
      kind: 'question',
      id: 'toolu_01',
      questions: [
        {
          header: null,
          question: 'Which scope?',
          multiSelect: false,
          options: [
            { label: 'Tokens', description: null },
            { label: 'Everything', description: 'All of it' },
          ],
        },
      ],
    });
    expect(blockedOn(permission).pendingDecision).toMatchObject({ id: 'perm-abc' });
  });

  it('clears it on the runner’s own clear, and keeps nothing it cannot read', () => {
    const fold = blockedOn(question);
    expect(
      foldSessionEvent(fold, entry(SESSION_EVENT_KINDS.AGENT_DECISION, { decision: null }))
        .pendingDecision,
    ).toBeNull();
    expect(blockedOn({ kind: 'question', id: 'x', questions: [] }).pendingDecision).toBeNull();
  });

  it('clears the decision an answer names, and only that one', () => {
    const fold = blockedOn(question);
    expect(
      foldSessionEvent(fold, entry(SESSION_EVENT_KINDS.DECISION_ANSWERED, { id: 'toolu_01' }))
        .pendingDecision,
    ).toBeNull();
    expect(
      foldSessionEvent(fold, entry(SESSION_EVENT_KINDS.DECISION_ANSWERED, { id: 'toolu_00' }))
        .pendingDecision,
    ).not.toBeNull();
  });

  it('clears it once the agent is anything but blocked, and keeps it while it stays blocked', () => {
    const fold = blockedOn(permission);
    expect(
      foldSessionEvent(fold, entry(SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'blocked' }))
        .pendingDecision,
    ).not.toBeNull();
    expect(
      foldSessionEvent(fold, entry(SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'working' }))
        .pendingDecision,
    ).toBeNull();
  });

  it('clears it when the session stops, fails, closes or restarts', () => {
    const fold = blockedOn(permission);
    for (const kind of [
      SESSION_EVENT_KINDS.STOPPED,
      SESSION_EVENT_KINDS.FAILED,
      SESSION_EVENT_KINDS.CLOSED,
      SESSION_EVENT_KINDS.RESTARTED,
    ]) {
      expect(foldSessionEvent(fold, entry(kind)).pendingDecision).toBeNull();
    }
  });

  it('takes no decision on a stopped session', () => {
    const stopped = foldSessionEvent(blockedOn(null), entry(SESSION_EVENT_KINDS.STOPPED));
    expect(
      foldSessionEvent(stopped, entry(SESSION_EVENT_KINDS.AGENT_DECISION, { decision: question }))
        .pendingDecision,
    ).toBeNull();
  });
});

describe('the agent report the fold keeps', () => {
  const observed = (payload: unknown) => entry(SESSION_EVENT_KINDS.AGENT_OBSERVED, payload);
  const blockedByItsOwnWord = foldSessionLog([
    entry(SESSION_EVENT_KINDS.REQUESTED),
    entry(SESSION_EVENT_KINDS.STARTED),
    observed({
      state: 'blocked',
      program: { state: 'blocked', kind: 'permission', message: 'approve Bash: pnpm test' },
    }),
  ]);

  it('keeps what the agent said about itself, absent fields read as null', () => {
    expect(blockedByItsOwnWord.agentReport).toEqual({
      state: 'blocked',
      kind: 'permission',
      progress: null,
      message: 'approve Bash: pnpm test',
      title: null,
    });
    // The error the state reads as done is kept as the agent said it.
    const failed = foldSessionEvent(
      blockedByItsOwnWord,
      observed({ state: 'done', program: { state: 'error', message: 'overloaded' } }),
    );
    expect(failed.agentReport).toMatchObject({ state: 'error', message: 'overloaded' });
  });

  it('drops it when an observation came from the screen, or says what this build cannot read', () => {
    expect(
      foldSessionEvent(blockedByItsOwnWord, observed({ state: 'blocked' })).agentReport,
    ).toBeNull();
    expect(
      foldSessionEvent(
        blockedByItsOwnWord,
        observed({ state: 'working', program: { state: 'dreaming' } }),
      ).agentReport,
    ).toBeNull();
  });

  it('follows a new message while the state stays the same, without restarting the clock', () => {
    const again = foldSessionEvent(
      blockedByItsOwnWord,
      observed({
        state: 'blocked',
        program: { state: 'blocked', kind: 'question', message: 'which one?' },
      }),
    );
    expect(again.agentReport).toMatchObject({ kind: 'question', message: 'which one?' });
    expect(again.lastObservedState).toBe('blocked');
    expect(again.observedSince).not.toBeNull();
  });

  // What breaks this: a newer runner's word is stored as the state, and the API answers what its contract has not.
  it('passes over a state this build does not know', () => {
    const blocked = foldSessionLog([
      entry(SESSION_EVENT_KINDS.STARTED),
      observed({ state: 'blocked' }),
    ]);
    expect(foldSessionEvent(blocked, observed({ state: 'levitating' }))).toMatchObject({
      lastObservedState: 'blocked',
    });
  });

  it('clears it when the session stops, fails, closes or restarts', () => {
    for (const kind of [
      SESSION_EVENT_KINDS.STOPPED,
      SESSION_EVENT_KINDS.FAILED,
      SESSION_EVENT_KINDS.CLOSED,
      SESSION_EVENT_KINDS.RESTARTED,
    ]) {
      expect(foldSessionEvent(blockedByItsOwnWord, entry(kind)).agentReport).toBeNull();
    }
  });
});

describe('the notice the fold keeps', () => {
  const notified = (payload: unknown) => entry(SESSION_EVENT_KINDS.AGENT_NOTIFIED, payload);
  const running = foldSessionLog([
    entry(SESSION_EVENT_KINDS.REQUESTED),
    entry(SESSION_EVENT_KINDS.STARTED),
  ]);

  it('keeps the latest line with when it came, and only one it can read', () => {
    const at = new Date('2026-11-02T10:00:00.000Z');
    const first = foldSessionEvent(
      running,
      entry(SESSION_EVENT_KINDS.AGENT_NOTIFIED, { id: 'n1', text: 'Tests pass.' }, at),
    );
    expect(first.notice).toEqual({ id: 'n1', text: 'Tests pass.', at: at.toISOString() });
    const second = foldSessionEvent(first, notified({ id: 'n2', text: 'Deployed.' }));
    expect(second.notice).toMatchObject({ id: 'n2', text: 'Deployed.' });
    expect(foldSessionEvent(second, notified({ id: 'n3', text: '' })).notice?.id).toBe('n2');
    expect(foldSessionEvent(second, notified({ text: 'no id' })).notice?.id).toBe('n2');
  });

  // The regression: a notice cleared with the agent's facts on a stop, so
  // "the tests pass, I'm done" vanished from the Inbox as the agent exited.
  it('outlives a stop or a restart, and goes when the session closes', () => {
    const told = foldSessionEvent(running, notified({ id: 'n1', text: 'Done.' }));
    for (const kind of [SESSION_EVENT_KINDS.STOPPED, SESSION_EVENT_KINDS.RESTARTED]) {
      expect(foldSessionEvent(told, entry(kind)).notice?.id).toBe('n1');
    }
    const closed = foldSessionEvent(told, entry(SESSION_EVENT_KINDS.CLOSED));
    expect(closed.notice).toBeNull();
    expect(foldSessionEvent(closed, notified({ id: 'n2', text: 'Late.' })).notice).toBeNull();
  });
});

describe('the pull requests the fold keeps watched', () => {
  const watched = (number: number, watch = true, githubRepoId = '821374923') =>
    entry(SESSION_EVENT_KINDS.PULL_WATCHED, { githubRepoId, number, watch });
  const running = foldSessionLog([
    entry(SESSION_EVENT_KINDS.REQUESTED),
    entry(SESSION_EVENT_KINDS.STARTED),
  ]);

  it('adds a watch once, ends one, and keeps the newest ten', () => {
    const two = foldSessionLog([watched(12), watched(12), watched(13)], running);
    expect(two.watchedPulls).toEqual([
      { githubRepoId: '821374923', number: 12 },
      { githubRepoId: '821374923', number: 13 },
    ]);
    expect(foldSessionEvent(two, watched(12, false)).watchedPulls).toEqual([
      { githubRepoId: '821374923', number: 13 },
    ]);
    const many = foldSessionLog(
      Array.from({ length: 12 }, (_, i) => watched(i + 1)),
      running,
    );
    expect(many.watchedPulls.map((pull) => pull.number)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(foldSessionEvent(two, watched(0)).watchedPulls).toHaveLength(2);
  });

  it('forgets every watch when the session closes', () => {
    const watching = foldSessionEvent(running, watched(12));
    expect(
      foldSessionEvent(watching, entry(SESSION_EVENT_KINDS.STOPPED)).watchedPulls,
    ).toHaveLength(1);
    expect(foldSessionEvent(watching, entry(SESSION_EVENT_KINDS.CLOSED)).watchedPulls).toEqual([]);
  });
});

describe('the files the fold keeps shared', () => {
  const shared = (id: string, extra: Record<string, unknown> = {}) =>
    entry(SESSION_EVENT_KINDS.FILE_SHARED, {
      id,
      name: `${id}.png`,
      mediaType: 'image/png',
      size: 1024,
      hasPreview: true,
      ...extra,
    });
  const running = foldSessionLog([
    entry(SESSION_EVENT_KINDS.REQUESTED),
    entry(SESSION_EVENT_KINDS.STARTED),
  ]);

  // The regression: a session that shares screenshots all day grows its row
  // without bound, or a payload this build cannot read lands on the row.
  it('keeps the newest twenty, each once, and only ones it can read', () => {
    const many = foldSessionLog(
      Array.from({ length: 22 }, (_, i) => shared(`f${i + 1}`)),
      running,
    );
    expect(many.sharedFiles).toHaveLength(20);
    expect(many.sharedFiles[0]).toMatchObject({ id: 'f3', name: 'f3.png', hasPreview: true });
    const again = foldSessionEvent(many, shared('f3'));
    expect(again.sharedFiles.map((file) => file.id).slice(-2)).toEqual(['f22', 'f3']);
    expect(again.sharedFiles).toHaveLength(20);
    expect(foldSessionEvent(running, shared('f1', { size: -1 })).sharedFiles).toEqual([]);
    expect(foldSessionEvent(running, shared('../etc')).sharedFiles).toEqual([]);
  });

  // The regression: a bot lists files whose host copy the close already took.
  it('keeps them through a stop and forgets them when the session closes', () => {
    const at = new Date('2026-11-03T10:00:00.000Z');
    const one = foldSessionEvent(
      running,
      entry(
        SESSION_EVENT_KINDS.FILE_SHARED,
        {
          id: 'f1',
          name: 'home.png',
          mediaType: 'image/png',
          size: 1,
          caption: 'The home page',
          hasPreview: true,
        },
        at,
      ),
    );
    expect(one.sharedFiles).toEqual([
      {
        id: 'f1',
        name: 'home.png',
        mediaType: 'image/png',
        size: 1,
        caption: 'The home page',
        hasPreview: true,
        at: at.toISOString(),
      },
    ]);
    expect(foldSessionEvent(one, entry(SESSION_EVENT_KINDS.STOPPED)).sharedFiles).toHaveLength(1);
    const closed = foldSessionEvent(one, entry(SESSION_EVENT_KINDS.CLOSED));
    expect(closed.sharedFiles).toEqual([]);
    expect(foldSessionEvent(closed, shared('f2')).sharedFiles).toEqual([]);
  });
});
