import type { SessionId } from '@oppenheimer/shared';
import { testId } from '../../__tests__/ids.spec-support';
import { BotApprovalEntity } from '../domain/approvals/bot-approval.entity';
import {
  approvalEventOf,
  approvalFinishedWords,
  approvalResolved,
  approvalStartedWords,
  approvedCallFailure,
  deniedWords,
  stoppedLine,
} from '../domain/approvals/bot-approval.policy';
import { BotApprovalChangedDomainEvent } from '../domain/events/bot-approval-changed.domain-event';
import { causeOf } from '../domain/messages/bot-step-cause.policy';
import { ASKED, failedBecause } from '../domain/messages/bot-step-outcome.policy';

const INVALID = expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' });

/**
 * A Needs input card is decided once: pending moves to
 * approved, denied or expired and never again; only an approved call records
 * what it answered, and an error ends it failed. The event the bot is then
 * told says who decided, what, and what came of it.
 */
const NOW = new Date('2026-10-15T10:00:00Z');

function pending(
  summary = 'Start Claude Code on build-02',
  extra: Partial<Parameters<typeof BotApprovalEntity.request>[0]> = {},
) {
  return BotApprovalEntity.request({
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    turnId: 'turn-1',
    tool: 'sessions_start',
    input: { task: 'Fix it', where: 'host' },
    summary,
    ...extra,
  });
}

/** What the workspace stream is told: without it the Inbox learns of a card only on a poll. */
function announced(approval: BotApprovalEntity) {
  return approval.domainEvents
    .filter((event) => event instanceof BotApprovalChangedDomainEvent)
    .map((event) => (event as BotApprovalChangedDomainEvent).status);
}

describe('BotApprovalEntity', () => {
  it('announces each move to its workspace: raised, decided, expired, run', () => {
    const approval = pending();
    expect(approval.domainEvents[0]).toMatchObject({
      aggregateId: approval.id,
      organizationId: 'org-1',
      botId: 'bot-1',
    });
    approval.approve(testId('user-1'), NOW);
    approval.recordResult('Started session s-1', false);
    expect(announced(approval)).toEqual(['pending', 'approved', 'approved']);

    const denied = pending();
    denied.deny(testId('user-1'), NOW);
    const expired = pending();
    expired.expire(NOW);
    expect([announced(denied), announced(expired)]).toEqual([
      ['pending', 'denied'],
      ['pending', 'expired'],
    ]);
  });

  it('announces nothing for a move it refuses', () => {
    const approval = pending();
    approval.approve(testId('user-1'), NOW);
    approval.clearEvents();
    expect(() => approval.deny(testId('user-1'), NOW)).toThrow(INVALID);
    expect(approval.domainEvents).toEqual([]);
  });

  // What breaks this: a card that says why it asks in English alone, or in a
  // code alone, which an older client cannot say.
  it('keeps why it asks as a code and in words, and neither when the call says it all', () => {
    const because = causeOf('hostRefused', { host: 'mac-mini', because: causeOf('EXEC_002') });
    expect(pending(undefined, { because })).toMatchObject({
      reviewCause: because,
      reviewNote: 'mac-mini refused: this program is not on the host’s allowlist',
    });
    expect(pending()).toMatchObject({ reviewCause: null, reviewNote: null });
  });

  it('starts pending, undecided, with a summary cut to fit the card', () => {
    const approval = pending('x'.repeat(600));
    expect(approval).toMatchObject({ status: 'pending', decidedAt: null, decidedByUserId: null });
    expect(approval.summary).toHaveLength(500);
    expect(approval.summary.endsWith('…')).toBe(true);
  });

  it('is approved by a person, then keeps what the call answered', () => {
    const approval = pending();
    approval.approve(testId('user-1'), NOW);
    expect(approval).toMatchObject({
      status: 'approved',
      decidedByUserId: 'user-1',
      decidedAt: NOW,
    });
    approval.recordResult('Started session s-1', false);
    expect(approval).toMatchObject({ status: 'approved', result: 'Started session s-1' });
  });

  it('ends failed when the approved call errored', () => {
    const approval = pending();
    approval.approve(testId('user-1'), NOW);
    approval.recordResult('SESSIONS_010: Host offline.', true);
    expect(approval.status).toBe('failed');
  });

  it('is denied with the person’s note, trimmed, and an empty note is none', () => {
    const denied = pending();
    denied.deny(testId('user-1'), NOW, '  use staging  ');
    expect(denied).toMatchObject({ status: 'denied', note: 'use staging' });
    const bare = pending();
    bare.deny(testId('user-1'), NOW, '   ');
    expect(bare.note).toBeNull();
  });

  it('expires with nobody deciding', () => {
    const approval = pending();
    approval.expire(NOW);
    expect(approval).toMatchObject({ status: 'expired', decidedByUserId: null, decidedAt: NOW });
  });

  it('refuses every second decision, and a result for anything not approved', () => {
    for (const settle of [
      (a: BotApprovalEntity) => a.approve(testId('user-1'), NOW),
      (a: BotApprovalEntity) => a.deny(testId('user-1'), NOW),
      (a: BotApprovalEntity) => a.expire(NOW),
    ]) {
      const approval = pending();
      settle(approval);
      expect(() => approval.approve(testId('user-2'), NOW)).toThrow(INVALID);
      expect(() => approval.deny(testId('user-2'), NOW)).toThrow(INVALID);
      expect(() => approval.expire(NOW)).toThrow(INVALID);
    }
    expect(() => pending().recordResult('x', false)).toThrow(INVALID);
  });

  it('remembers the status it was loaded in until a write lands', () => {
    const approval = pending();
    approval.approve(testId('user-1'), NOW);
    expect(approval.statusAtLoad).toBe('pending');
    approval.markPersisted();
    expect(approval.statusAtLoad).toBe('approved');
  });
});

describe('the words that open an approval’s turns', () => {
  it('says who approved what, and that it runs now', () => {
    const approval = pending();
    approval.approve(testId('user-1'), NOW);
    expect(approvalStartedWords(approval, 'Ana')).toBe(
      'Ana approved: Start Claude Code on build-02\nIt is running now.',
    );
  });

  it('says what the approved call answered, and that a failed one failed', () => {
    const approval = pending();
    approval.approve(testId('user-1'), NOW);
    approval.recordResult('Started session s-1.', false);
    expect(approvalFinishedWords(approval, 'Ana', { isError: false })).toBe(
      'Ana approved a call, and it finished: Start Claude Code on build-02\nIt ran: Started session s-1.',
    );
    const failed = pending();
    failed.approve(testId('user-1'), NOW);
    failed.recordResult('Host offline.', true);
    expect(approvalFinishedWords(failed, 'Ana', { isError: true })).toContain(
      'It ran and failed: Host offline.',
    );
  });

  it('says who denied it, with their note, and names nobody when the name is unknown', () => {
    const approval = pending();
    approval.deny(testId('user-1'), NOW, 'Use staging');
    expect(deniedWords(approval, ' ')).toBe(
      'The person denied: Start Claude Code on build-02\nTheir note: Use staging',
    );
  });
});

describe('approvedCallFailure', () => {
  // What breaks this: "Done: Run pnpm test" over a command that ended with exit code 1.
  it('is the reason of a call that answered and did not do its work', () => {
    expect(
      approvedCallFailure({
        content: 'It ran.\nExit code 1',
        isError: false,
        outcome: failedBecause('Exit code 1'),
      }),
    ).toEqual({ kind: 'failed', reason: 'Exit code 1' });
  });

  it('is the first line of a call that errored', () => {
    expect(
      approvedCallFailure({ content: 'SESSIONS_010: Host offline.\nTry later', isError: true }),
    ).toEqual({ kind: 'failed', reason: 'SESSIONS_010: Host offline.' });
  });

  // What breaks this: "Done" over a call Gmail stopped, or the advice to the model shown as the reason.
  it('names the system that limited the call and until when, whether it errored or stopped partway', () => {
    const rateLimit = { system: 'Gmail', resetAt: NOW };
    for (const isError of [true, false]) {
      expect(
        approvedCallFailure({ content: 'MAIL_008: wait, do not retry', isError, rateLimit }),
      ).toEqual({
        kind: 'failed',
        reason: 'Gmail is limiting requests until 10:00 UTC, so some of it may not be done.',
        cause: { code: 'rateLimited', values: { system: 'Gmail', until: NOW.toISOString() } },
      });
    }
  });

  it('is null for a call that did its work, or put another on a card', () => {
    expect(approvedCallFailure({ content: 'Sent', isError: false })).toBeNull();
    expect(approvedCallFailure({ content: 'Asked', isError: false, outcome: ASKED })).toBeNull();
  });
});

describe('approvalEventOf', () => {
  const SESSION = testId<SessionId>('0b6c3f0e-5a7d-4c1e-9f2a-1d2e3f4a5b6c');

  it('carries the session the approved call said it started, whatever its words', () => {
    const approval = pending();
    approval.approve(testId('user-1'), NOW);
    approval.recordResult('Done: the agent is on it.', false, SESSION);
    expect(approvalEventOf(approval)).toMatchObject({ outcome: 'approved', sessionId: SESSION });
  });

  // What breaks this: "it may have done it" about a terminal, and no way to the terminal.
  it('keeps the session of a call that may have reached it and was not confirmed', () => {
    const unsure = pending();
    unsure.approve(testId('user-1'), NOW);
    unsure.recordResult('The host did not answer in time; it may have done it.', true, SESSION);
    expect(approvalEventOf(unsure)).toMatchObject({ outcome: 'failed', sessionId: SESSION });
  });

  it('carries no session for a call that reached none, or a denied one', () => {
    const quiet = pending();
    quiet.approve(testId('user-1'), NOW);
    quiet.recordResult(`Started session ${SESSION} on host h-1.`, false);
    expect(approvalEventOf(quiet)).toMatchObject({ outcome: 'approved', sessionId: null });

    const failed = pending();
    failed.approve(testId('user-1'), NOW);
    failed.recordResult('SESSIONS_010: Host offline.', true);
    expect(approvalEventOf(failed)).toMatchObject({ outcome: 'failed', sessionId: null });

    const denied = pending();
    denied.deny(testId('user-1'), NOW, null);
    expect(approvalEventOf(denied)).toMatchObject({ outcome: 'denied', sessionId: null });
  });
});

describe('availableDecisions', () => {
  it('offers, in order, a yes, the yes for its subject and for the tool, a no that carries on and a no that stops', () => {
    const card = pending('Start it', { subject: { kind: 'project', key: 'p-1', label: 'XRP' } });
    expect(card.availableDecisions).toEqual([
      'approve',
      'approve_for_subject',
      'approve_always',
      'deny',
      'stop',
    ]);
  });

  it('offers no yes that stands for a tool decided call by call, nor for a subject the card does not name', () => {
    expect(pending('Merge it', { perCallOnly: true }).availableDecisions).toEqual([
      'approve',
      'deny',
      'stop',
    ]);
    expect(pending().availableDecisions).toEqual(['approve', 'approve_always', 'deny', 'stop']);
  });
});

describe('a no that stops the turn', () => {
  it('is a line outside any turn, saying who stopped what, with the note, naming its card', () => {
    const approval = pending();
    approval.deny(testId('user-1'), NOW, 'Not today');
    const line = stoppedLine(approval, 'Ana');
    expect(line).toMatchObject({
      turnId: null,
      role: 'event',
      content:
        'Ana denied and stopped your turn: Start Claude Code on build-02\nTheir note: Not today',
      event: { kind: 'approval', outcome: 'stopped', approvalId: approval.id },
    });
    expect(approval.status).toBe('denied');
  });
});

describe('approvalResolved', () => {
  it('tells every chat which card closed and how, with its line', () => {
    const approval = pending();
    const of = (decision: Parameters<typeof approvalResolved>[1]) =>
      approvalResolved(approval, decision).outcome;
    expect(approvalResolved(approval, 'approve')).toEqual({
      type: 'approval_resolved',
      approvalId: approval.id,
      outcome: 'approved',
      tool: 'sessions_start',
      summary: 'Start Claude Code on build-02',
    });
    expect([of('approve_always'), of('deny'), of('stop'), of('expired')]).toEqual([
      'approved',
      'denied',
      'stopped',
      'expired',
    ]);
  });
  // What breaks this: "Always allow" on a card raised under a tool's old name
  // (#1352) saving a setting no tool reads any more.
  it('leaves an Always allow on a card raised under a tool’s old name on the tool that does its work now, at its place', () => {
    const approval = pending('Start a cloud session', {
      tool: 'start_cloud_session',
      input: { task: 'Fix it', project_id: 'p-1' },
    });
    approval.approve(testId('user-1'), NOW, null, 'tool');
    expect(approval.standing()?.getProps()).toMatchObject({
      tool: 'sessions_start:cloud',
      decision: 'allow',
    });
  });

  // What breaks this: "Always allow" or "Always allow for …" on a cloud
  // start that also lets host starts run unasked, as one sessions_start row.
  it('leaves a yes that stands on sessions_start at the place its call runs only', () => {
    const subject = { kind: 'project', key: 'p-1', label: 'XRP' };
    const cloud = pending('Start a cloud session', {
      input: { task: 'Fix it', project_id: 'p-1', where: 'cloud' },
      subject,
    });
    cloud.approve(testId('user-1'), NOW, null, 'subject');
    expect(cloud.standing()?.getProps()).toMatchObject({ tool: 'sessions_start:cloud', subject });
    const host = pending();
    host.approve(testId('user-1'), NOW, null, 'tool');
    expect(host.standing()?.getProps()).toMatchObject({ tool: 'sessions_start:host' });
  });

  it('leaves nothing standing for a sessions_start card that names no place', () => {
    const approval = pending('Start', { input: { task: 'Fix it' } });
    approval.approve(testId('user-1'), NOW, null, 'tool');
    expect(approval.standing()).toBeNull();
  });
});
