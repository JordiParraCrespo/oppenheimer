/**
 * What a webhook delivery says moved on a repository's pull requests, for the
 * stored queue to read again: which pull requests, or the head commit a
 * status names, and whether one closed. GitHub's payload is not what is
 * stored; the read that follows is (`pull-requests`' refresh), so this keeps
 * only what decides what to read.
 *
 * | GitHub                                         | Touch                      |
 * |------------------------------------------------|----------------------------|
 * | `pull_request` `closed`                         | `closed`, its `updated_at` |
 * | `pull_request` any other action                 | `changed`, `pull`          |
 * | `pull_request_review` any action                | `changed`, `review`        |
 * | `check_suite` `completed`                       | `changed`, `checks`, its pull requests |
 * | `status`                                        | `head`, its commit         |
 *
 * Any other action of `pull_request` (`edited`, `synchronize`,
 * `review_requested`, `ready_for_review`, `reopened`, `labeled`…) is read
 * again whole: the title, the head, the requested reviewers or the draft flag
 * may have moved, and reading one pull request is cheaper than knowing which.
 */
export interface PullRequestTouch {
  githubRepoId: number;
  kind: 'closed' | 'changed' | 'head';
  /** The pull requests it names: the one that closed, or the ones that changed. */
  numbers: number[];
  /** What moved on them, for how long the read that follows waits; null for `closed` and `head`. */
  moved: 'pull' | 'review' | 'checks' | null;
  /** The commit a status names, for `head`. */
  headSha: string | null;
  /** GitHub's `updated_at` on the pull request that closed, for `closed`. */
  updatedAt: string | null;
}

type Json = Record<string, unknown>;

function obj(value: unknown): Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Json)
    : {};
}

function positive(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** The pull requests a check suite names, as GitHub lists them on it. */
function numbersOf(pulls: unknown): number[] {
  if (!Array.isArray(pulls)) return [];
  return [...new Set(pulls.map((pull) => positive(obj(pull).number)))].filter(
    (number): number is number => number !== null,
  );
}

export function pullRequestTouchOf(eventName: string, payload: Json): PullRequestTouch | null {
  const githubRepoId = positive(obj(payload.repository).id);
  if (githubRepoId === null) return null;
  const touch = { githubRepoId, numbers: [], moved: null, headSha: null, updatedAt: null };
  const changed = (numbers: number[], moved: 'pull' | 'review' | 'checks'): PullRequestTouch => ({
    ...touch,
    kind: 'changed',
    numbers,
    moved,
  });
  const action = text(payload.action);
  switch (eventName) {
    case 'pull_request': {
      const pull = obj(payload.pull_request);
      const number = positive(pull.number);
      if (number === null) return null;
      const updatedAt = text(pull.updated_at);
      if (action === 'closed' && updatedAt) {
        return { ...touch, kind: 'closed', numbers: [number], updatedAt };
      }
      return changed([number], 'pull');
    }
    case 'pull_request_review': {
      const number = positive(obj(payload.pull_request).number);
      return number === null ? null : changed([number], 'review');
    }
    case 'check_suite': {
      if (action !== 'completed') return null;
      const numbers = numbersOf(obj(payload.check_suite).pull_requests);
      return numbers.length > 0 ? changed(numbers, 'checks') : null;
    }
    case 'status': {
      const headSha = text(payload.sha);
      return headSha ? { ...touch, kind: 'head', headSha } : null;
    }
    default:
      return null;
  }
}
