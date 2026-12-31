import type { CreateSessionDto, HostId } from '@oppenheimer/shared';
import { defaultModelFor } from '@oppenheimer/shared/agents';

/** The agent a review session runs. */
const REVIEW_AGENT = 'claude-code' as const;

/** What a review session needs to know of the pull request it reviews. */
export interface ReviewedPullRequest {
  installationId: string;
  githubRepoId: number;
  repository: string;
  number: number;
  title: string;
  headRef: string;
  baseRef: string;
}

/**
 * The first task a review session starts on. It asks for a short opening (what
 * changes, the riskiest part, where to look first), then a wait, and it rules
 * out edits: the session is for reading the pull request, not for changing it.
 * It goes to the agent, so it is not translated.
 */
export function reviewPrompt(pull: ReviewedPullRequest): string {
  const base = `origin/${pull.baseRef}`;
  return [
    `Help me review pull request #${pull.number} in ${pull.repository}: "${pull.title}".`,
    `This worktree is its head branch (${pull.headRef}); it merges into ${pull.baseRef}.`,
    `Read the change with \`git diff ${base}...HEAD\` (run \`git fetch origin ${pull.baseRef}\` first only if ${base} is missing).`,
    'Answer first in 2 or 3 short lines: what it changes, the riskiest part, and where I should look first.',
    'Then wait for my questions. Do not edit files, commit or push.',
  ].join('\n');
}

/**
 * The session a review asks for: Claude Code on its default model, in a
 * worktree cut from the head branch on the picked host, on the review prompt.
 * It runs at `auto`, Claude Code's auto mode: no prompt on every `git diff`
 * or test run, but each action is checked before it runs, since a pull
 * request's own text reaches the agent.
 */
export function reviewSessionInput(pull: ReviewedPullRequest, hostId: HostId): CreateSessionDto {
  return {
    hostId,
    agent: REVIEW_AGENT,
    name: `Review #${pull.number}`,
    checkouts: [
      {
        installationId: pull.installationId,
        githubRepoId: pull.githubRepoId,
        baseBranch: pull.headRef,
      },
    ],
    cwdGithubRepoId: pull.githubRepoId,
    launch: { model: defaultModelFor(REVIEW_AGENT) ?? undefined, permission: 'auto' },
    prompt: reviewPrompt(pull),
  };
}
