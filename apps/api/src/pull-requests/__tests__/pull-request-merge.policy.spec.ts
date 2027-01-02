import { describe, expect, it } from 'vitest';
import {
  checkStateOf,
  checkTallyOf,
  latestVerdicts,
  type MergeFacts,
  mergeBlocker,
  mergeGates,
  scopeOf,
} from '../domain/pull-request-merge.policy';
import { SCOPE_CASES } from './pull-request-scope.spec-support';

const READY: MergeFacts = {
  draft: false,
  merged: false,
  state: 'open',
  mergeable: true,
  mergeableState: 'clean',
  checks: 'passing',
  verdicts: ['APPROVED'],
};

describe('what holds a pull request', () => {
  it('names nothing when it can merge, or when it is already merged or closed', () => {
    expect(mergeBlocker(READY)).toBeNull();
    expect(mergeBlocker({ ...READY, merged: true, draft: true })).toBeNull();
    expect(mergeBlocker({ ...READY, state: 'closed', mergeable: false })).toBeNull();
  });

  it('names the first thing to do: draft, then conflicts, then checks, then review', () => {
    const everything: MergeFacts = {
      ...READY,
      draft: true,
      mergeable: false,
      checks: 'failing',
      verdicts: ['CHANGES_REQUESTED'],
    };
    expect(mergeBlocker(everything)).toBe('draft');
    expect(mergeBlocker({ ...everything, draft: false })).toBe('conflicts');
    expect(mergeBlocker({ ...everything, draft: false, mergeable: true })).toBe('checks_failing');
    expect(mergeBlocker({ ...everything, draft: false, mergeable: true, checks: 'running' })).toBe(
      'checks_running',
    );
    expect(mergeBlocker({ ...everything, draft: false, mergeable: true, checks: 'passing' })).toBe(
      'changes_requested',
    );
  });

  it('reads GitHub’s mergeable_state for what the rules above do not cover', () => {
    expect(mergeBlocker({ ...READY, mergeableState: 'behind' })).toBe('behind');
    expect(mergeBlocker({ ...READY, mergeableState: 'blocked', verdicts: [] })).toBe(
      'approval_required',
    );
    expect(mergeBlocker({ ...READY, mergeableState: 'dirty', mergeable: null })).toBe('conflicts');
  });
});

describe('the path to merge', () => {
  it('marks each gate met, failed or still to come', () => {
    expect(mergeGates(READY)).toEqual({
      checks: 'done',
      conflicts: 'done',
      merge: 'pending',
    });
    expect(mergeGates({ ...READY, checks: 'running', mergeable: null, verdicts: [] })).toEqual({
      checks: 'pending',
      conflicts: 'pending',
      merge: 'pending',
    });
    expect(
      mergeGates({
        ...READY,
        checks: 'failing',
        mergeable: false,
        verdicts: ['APPROVED', 'CHANGES_REQUESTED'],
      }),
    ).toEqual({ checks: 'failed', conflicts: 'failed', merge: 'pending' });
  });

  it('waits on checks GitHub would not show, and passes a head that has none', () => {
    expect(mergeGates({ ...READY, checks: 'unavailable' }).checks).toBe('pending');
    expect(mergeGates({ ...READY, checks: 'none' }).checks).toBe('done');
  });
});

describe('each reviewer’s latest verdict', () => {
  it('keeps the last approval or change request, never lets a later comment undo it, and skips the author', () => {
    const reviews = [
      { login: 'ana', state: 'CHANGES_REQUESTED' },
      { login: 'ana', state: 'APPROVED' },
      { login: 'ana', state: 'COMMENTED' },
      { login: 'bo', state: 'COMMENTED' },
      { login: 'cy', state: 'DISMISSED' },
      { login: 'author', state: 'APPROVED' },
    ];
    expect(latestVerdicts(reviews, 'author')).toEqual(['APPROVED', 'COMMENTED']);
  });
});

describe('whose queue a pull request is in', () => {
  // The stored queue's SQL is held to the same cases on Postgres
  // (`stored-pull-requests.integration.spec.ts`).
  it.each(SCOPE_CASES)('$name: $scope', ({ pull, viewer, scope }) => {
    expect(scopeOf(pull, viewer)).toBe(scope);
  });
});

// GitHub refusing the checks must not read as a head that has none: "none"
// says ready to merge, "unavailable" says we could not look.
describe('the checks of a head', () => {
  const TALLY = { state: 'failing', total: 3, passed: 1, failed: 1, pending: 1 } as const;

  it('stand as GitHub said, and unavailable when it would not', () => {
    expect(checkStateOf({ state: 'none' })).toBe('none');
    expect(checkStateOf(null)).toBe('unavailable');
  });

  it('are counted with the ones that failed, none named when none was read', () => {
    expect(checkTallyOf({ ...TALLY, failing: ['lint'] })).toStrictEqual({
      ...TALLY,
      failing: ['lint'],
    });
    expect(checkTallyOf(TALLY)).toStrictEqual({ ...TALLY, failing: [] });
  });

  it('count nothing when GitHub would not show them', () => {
    expect(checkTallyOf(null)).toStrictEqual({
      state: 'unavailable',
      total: 0,
      passed: 0,
      failed: 0,
      pending: 0,
      failing: [],
    });
  });
});
