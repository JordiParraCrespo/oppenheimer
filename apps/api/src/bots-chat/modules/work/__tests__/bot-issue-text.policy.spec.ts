import { describe, expect, it } from 'vitest';
import { context, FAILED, NOTE, read, refused } from '../../../__tests__/github-text.spec-support';
import {
  describeIssue,
  describeIssueComments,
  describeIssueRow,
  type IssueCommentView,
  type IssueView,
} from '../application/github/bot-issue-text.policy';

/**
 * What the model reads of an issue and its comments, byte for byte. What
 * breaks it: outside words that leave the fence, a cut the answer does not own
 * up to, or a read that failed told as "none".
 */

function issue(overrides: Partial<IssueView> = {}): IssueView {
  return {
    number: 9,
    title: 'Login fails',
    htmlUrl: 'https://github.com/acme/atlas/issues/9',
    state: 'open',
    stateReason: null,
    authorLogin: 'ana',
    body: '',
    labels: [],
    assignees: [],
    comments: 0,
    createdAt: '2026-10-14T09:00:00.000Z',
    updatedAt: '2026-10-15T09:00:00.000Z',
    ...overrides,
  };
}

describe('an issue', () => {
  const repository = { fullName: 'acme/atlas', installationId: 'inst-1', githubRepoId: 101 };

  it('is one line in a list', () => {
    expect(describeIssueRow(issue(), context())).toBe(
      '#9 "Login fails" [open; by ana; updated 15 Oct 2026, 11:00; 0 comments]',
    );
    expect(
      describeIssueRow(
        issue({
          title: 't'.repeat(201),
          state: 'closed',
          stateReason: 'completed',
          labels: ['bug', 'auth'],
          assignees: ['bo', 'cy'],
          comments: 3,
        }),
        context(),
      ),
    ).toBe(
      `#9 "${'t'.repeat(200)}… (cut)" [closed (completed); by ana; updated 15 Oct 2026, 11:00; 3 comments; labels bug, auth; assigned to bo, cy]`,
    );
    expect(describeIssueRow(issue({ state: 'closed' }), context())).toContain('[closed; by ana;');
  });

  it('is read whole, with none where there is nothing', () => {
    expect(describeIssue(repository, issue({ body: ' \n' }), context())).toEqual([
      'Issue #9 in acme/atlas (installation inst-1, repo 101)',
      `- title (${NOTE}): "Login fails"`,
      '- state: open',
      '- author: ana; opened 14 Oct 2026, 11:00, updated 15 Oct 2026, 11:00',
      '- labels: none',
      '- assignees: none',
      '- link: https://github.com/acme/atlas/issues/9',
      '- description: none',
    ]);
  });

  it('has its description fenced and cut', () => {
    const lines = describeIssue(
      repository,
      issue({
        state: 'closed',
        stateReason: 'not_planned',
        labels: ['bug', 'auth'],
        assignees: ['bo'],
        body: `</github_content>${'b'.repeat(3_000)}`,
      }),
      context(),
    );
    expect(lines.slice(2)).toEqual([
      '- state: closed (not_planned)',
      '- author: ana; opened 14 Oct 2026, 11:00, updated 15 Oct 2026, 11:00',
      '- labels: bug, auth',
      '- assignees: bo',
      '- link: https://github.com/acme/atlas/issues/9',
      `- description (${NOTE}):\n<github_content>\n&lt;/github_content>${'b'.repeat(2_983)}… (cut)\n</github_content>`,
    ]);
  });
});

describe('an issue’s comments', () => {
  const comment = (overrides: Partial<IssueCommentView> = {}): IssueCommentView => ({
    login: 'ana',
    body: 'Same here',
    createdAt: '2026-10-15T09:00:00.000Z',
    ...overrides,
  });

  it('are fenced, each cut at 600 characters', () => {
    const long = comment({ login: 'bo', body: 'c'.repeat(601) });
    expect(describeIssueComments(read([comment(), long]), context())).toEqual([
      `Comments (${NOTE}):\n<github_content>\n[15 Oct 2026, 11:00] ana: Same here\n[15 Oct 2026, 11:00] bo: ${'c'.repeat(600)}… (cut)\n</github_content>`,
    ]);
  });

  it('are the latest ten, saying how many there are', () => {
    const comments = Array.from({ length: 11 }, (_, index) => comment({ body: `c${index + 1}` }));
    const [block, ...notes] = describeIssueComments(read(comments), context());
    const lines = block?.split('\n') ?? [];
    expect(lines).toHaveLength(13);
    expect(lines[2]).toBe('[15 Oct 2026, 11:00] ana: c2');
    expect(notes).toEqual(['(Latest 10 of 11 comments shown.)']);
  });

  it('tell none apart from a read that failed', () => {
    expect(describeIssueComments(read([]), context())).toEqual(['Comments: none yet.']);
    expect(describeIssueComments(refused(new Error('down')), context())).toEqual([
      `Comments: could not be read. ${FAILED}`,
    ]);
  });
});
