import { describe, expect, it } from 'vitest';
import { pullRequestTouchOf } from '../infrastructure/github-pull-touch.util';

/**
 * Contract tests: GitHub's payloads, trimmed to what decides what the stored
 * queue reads again. A payload GitHub changes breaks a test here rather than
 * a queue that quietly stops moving.
 */

const repository = { id: 821374923, full_name: 'acme/xrp-mobile' };
const pull = { number: 124, updated_at: '2026-12-19T09:59:00Z' };

function touch(eventName: string, payload: Record<string, unknown>) {
  return pullRequestTouchOf(eventName, { repository, ...payload });
}

describe('pull request deliveries', () => {
  it('marks a closed pull request closed, with GitHub’s time on it, merged or not', () => {
    for (const merged of [true, false]) {
      expect(
        touch('pull_request', { action: 'closed', pull_request: { ...pull, merged } }),
      ).toEqual({
        githubRepoId: 821374923,
        kind: 'closed',
        numbers: [124],
        moved: null,
        headSha: null,
        updatedAt: '2026-12-19T09:59:00Z',
      });
    }
  });

  it.each([
    'opened',
    'reopened',
    'edited',
    'synchronize',
    'ready_for_review',
    'converted_to_draft',
    'review_requested',
    'review_request_removed',
    'labeled',
  ])('reads a pull request again on %s', (action) => {
    expect(touch('pull_request', { action, pull_request: pull })).toMatchObject({
      kind: 'changed',
      numbers: [124],
      moved: 'pull',
    });
  });

  it('reads one again when a review is submitted or dismissed', () => {
    for (const action of ['submitted', 'dismissed', 'edited']) {
      expect(touch('pull_request_review', { action, pull_request: pull })).toMatchObject({
        kind: 'changed',
        numbers: [124],
        moved: 'review',
      });
    }
  });
});

describe('check deliveries', () => {
  it('reads every pull request a completed suite names, once each', () => {
    expect(
      touch('check_suite', {
        action: 'completed',
        check_suite: { pull_requests: [{ number: 3 }, { number: 5 }, { number: 3 }] },
      }),
    ).toMatchObject({ kind: 'changed', numbers: [3, 5], moved: 'checks' });
  });

  it('reads nothing for a suite still running or naming no pull request', () => {
    expect(
      touch('check_suite', {
        action: 'requested',
        check_suite: { pull_requests: [{ number: 3 }] },
      }),
    ).toBeNull();
    expect(
      touch('check_suite', { action: 'completed', check_suite: { pull_requests: [] } }),
    ).toBeNull();
  });

  it('names the commit a status is on, whatever its state', () => {
    for (const state of ['pending', 'success', 'failure']) {
      expect(touch('status', { state, sha: 'abc1234' })).toMatchObject({
        kind: 'head',
        headSha: 'abc1234',
        numbers: [],
      });
    }
  });
});

describe('what it does not read', () => {
  it('ignores a delivery with no repository id or no pull request number', () => {
    expect(pullRequestTouchOf('pull_request', { action: 'opened', pull_request: pull })).toBeNull();
    expect(touch('pull_request', { action: 'opened', pull_request: { number: 'x' } })).toBeNull();
  });

  it('ignores events that move no lane, gate or row', () => {
    expect(touch('push', { ref: 'refs/heads/main' })).toBeNull();
    expect(touch('issue_comment', { action: 'created', issue: { number: 124 } })).toBeNull();
    expect(
      touch('pull_request_review_comment', { action: 'created', pull_request: pull }),
    ).toBeNull();
  });
});
