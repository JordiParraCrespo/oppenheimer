import { emptyScope } from '@oppenheimer/backend-authz';
import type { HostId } from '@oppenheimer/shared';
import { testId } from '../../../../../__tests__/ids.spec-support';
import { commandBusFake, queryBusFake } from '../../../../../__tests__/nest-fakes.spec-support';
import { watchUnexpectedCalls } from '../../../../../__tests__/port-fake.spec-support';
import { AddPullRequestCommentCommand } from '../../../../../pull-requests/commands/add-pull-request-comment/add-pull-request-comment.command';
import { AddPullRequestConversationCommentCommand } from '../../../../../pull-requests/commands/add-pull-request-conversation-comment/add-pull-request-conversation-comment.command';
import { MergePullRequestCommand } from '../../../../../pull-requests/commands/merge-pull-request/merge-pull-request.command';
import { RecordCiFindingsCommand } from '../../../../../pull-requests/commands/record-ci-findings/record-ci-findings.command';
import { StartReviewSessionCommand } from '../../../../../pull-requests/commands/start-review-session/start-review-session.command';
import { SubmitPullRequestReviewCommand } from '../../../../../pull-requests/commands/submit-pull-request-review/submit-pull-request-review.command';
import { approvedWriteFake } from '../../../../__tests__/bots-chat-collaborators.spec-support';
import { CALL_CLOCK } from '../../../../__tests__/call-clock.spec-support';
import type { BotApprovalRequesterPort } from '../../../../application/approvals/bot-approval-requester.port';
import type { BotToolContext } from '../../../../application/tools/bot-tool.factory';
import { NO_PERMISSIONS } from '../../../../domain/approvals/bot-tool-permission.policy';
import { BotTurnBudget } from '../../../../domain/turns/bot-turn-budget.policy';
import { botSessionWatchResolverFake } from '../../__tests__/work-collaborators.spec-support';
import { BotPullRequestToolsFactory } from '../github/bot-pull-request-tools.factory';
import type { BotSessionWatchResolver } from '../sessions/bot-session-watch.resolver';

const watch = watchUnexpectedCalls();

/**
 * Commenting, reviewing, merging and review sessions reach GitHub or a host
 * in the owner's name, so they ask: under Auto nothing is
 * dispatched, a card names the pull request by repository, number and
 * title, and a merge's card is pinned to the head it was raised on, so a
 * push while it waits is never merged unseen. Under Full access the
 * pull-requests module's own commands run in the owner's scope. The
 * commands themselves are that module's specs.
 */
const owner = emptyScope(testId('owner-1'), testId('org-1'));
const INSTALLATION = '11111111-1111-4111-8111-111111111111';
const HOME = testId<HostId>('33333333-3333-4333-8333-333333333333');
const HEAD = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
const PR = { installation_id: INSTALLATION, github_repo_id: 7, number: 412 };

const pull = (overrides: Record<string, unknown> = {}) => ({
  repository: 'acme/api',
  number: 412,
  title: 'Fix the thing',
  state: 'open',
  headSha: HEAD,
  ...overrides,
});

function setup(
  permission: BotToolContext['permission'],
  read: () => unknown = () => pull(),
  homeHostId: HostId | null = HOME,
) {
  const queryBus = { execute: vi.fn(async () => read()) };
  const commandBus = {
    execute: vi.fn(async (command: unknown) => {
      if (command instanceof StartReviewSessionCommand) {
        return { sessionId: 'session-1', hints: [] as string[] };
      }
      if (command instanceof RecordCiFindingsCommand) return HEAD;
      return { htmlUrl: 'https://github.com/acme/api/pull/412#issuecomment-1' };
    }),
  };
  const approvals = {
    request: vi.fn<BotApprovalRequesterPort['request']>(async () => ({
      status: 'requested',
      approvalId: 'approval-1',
    })),
  };
  const context: BotToolContext = {
    owner,
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    conversationId: 'bot-1',
    turnId: 'turn-1',
    homeHostId,
    timeZone: 'UTC',
    permission,
    permissions: NO_PERMISSIONS,
    approvals,
    budget: new BotTurnBudget(),
    clock: CALL_CLOCK,
    credentialScopes: null,
  };
  const watches = {
    follow: vi.fn<BotSessionWatchResolver['follow']>(async () => 'You are subscribed to it.'),
  };
  const factory = new BotPullRequestToolsFactory(
    queryBusFake(queryBus.execute),
    commandBusFake(commandBus.execute),
    botSessionWatchResolverFake(watches),
  );
  const definition = (name: string) => {
    const found = factory.definitions().find((candidate) => candidate.name === name);
    if (!found) throw new Error(`no tool ${name}`);
    return found;
  };
  const call = (name: string, input: unknown) =>
    definition(name).bind(context).run(input, { signal: new AbortController().signal });
  const dispatched = () => commandBus.execute.mock.calls.map(([command]) => command);
  return { call, definition, context, approvals, dispatched, watches };
}

describe('BotPullRequestToolsFactory under Auto', () => {
  it('raises a merge card that names the pull request and is pinned to its head, and merges nothing', async () => {
    const { call, approvals, dispatched } = setup('auto');

    const result = await call('merge_pull_request', PR);

    expect(dispatched()).toEqual([]);
    expect(approvals.request).toHaveBeenCalledWith(
      expect.objectContaining({
        tool: 'merge_pull_request',
        input: expect.objectContaining({ number: 412, method: 'squash', head_sha: HEAD }),
        summary: 'Merge acme/api#412 "Fix the thing" (squash, at a1b2c3d)',
      }),
    );
    expect(result.isError).toBeFalsy();
  });

  it('raises no card for a pull request that is already merged, or one pushed to since the bot read it', async () => {
    const merged = setup('auto', () => pull({ state: 'merged' }));
    const closed = await merged.call('merge_pull_request', PR);
    const moved = setup('auto');
    const stale = await moved.call('merge_pull_request', { ...PR, head_sha: 'f'.repeat(40) });

    expect(closed).toMatchObject({ isError: true, content: expect.stringContaining('is merged') });
    expect(stale).toMatchObject({
      isError: true,
      content: expect.stringContaining('get_pull_request'),
    });
    expect(merged.approvals.request).not.toHaveBeenCalled();
    expect(moved.approvals.request).not.toHaveBeenCalled();
  });

  it('says on a review card what the verdict is, and refuses any other with nothing said', async () => {
    const { call, approvals } = setup('auto');

    await call('review_pull_request', { ...PR, verdict: 'approve' });
    const empty = await call('review_pull_request', { ...PR, verdict: 'request_changes' });
    const unsaid = await call('review_pull_request', { ...PR, verdict: 'comment', body: '  ' });

    expect(approvals.request).toHaveBeenCalledTimes(1);
    expect(approvals.request.mock.calls[0]?.[0].summary).toBe(
      'Approve acme/api#412 "Fix the thing"',
    );
    expect(empty.isError).toBe(true);
    expect(unsaid.isError).toBe(true);
  });

  it.each(['auto', 'full'] as const)(
    'refuses a line comment missing its line under %s, never posting it on the conversation instead',
    async (permission) => {
      const { call, approvals, dispatched } = setup(permission);

      const result = await call('comment_on_pull_request', {
        ...PR,
        body: 'Nit',
        path: 'src/a.ts',
      });

      expect(result).toMatchObject({
        isError: true,
        content: expect.stringContaining('path and line'),
      });
      expect(approvals.request).not.toHaveBeenCalled();
      expect(dispatched()).toEqual([]);
    },
  );
});

describe('BotPullRequestToolsFactory carrying out an approved call', () => {
  it('merges in the owner’s scope at the head the card stored', async () => {
    const { definition, context, dispatched } = setup('auto');

    const result = await definition('merge_pull_request').runApproved(
      { ...PR, method: 'squash', head_sha: HEAD },
      { ...context, approvalId: 'approval-1', ...watch(approvedWriteFake()) },
      new AbortController().signal,
    );

    const [merge] = dispatched() as MergePullRequestCommand[];
    expect(merge).toBeInstanceOf(MergePullRequestCommand);
    expect(merge).toMatchObject({
      scope: owner,
      address: { installationId: INSTALLATION, githubRepoId: 7, number: 412 },
      method: 'squash',
      expectedHeadSha: HEAD,
    });
    expect(result.isError).toBe(false);
  });

  // What breaks this: a review session the bot started but was never woken
  // by, so it either polled or never reported back.
  it('starts one review session per approval on the stored host, links the chat to it and follows it', async () => {
    const { definition, context, dispatched, watches } = setup('auto');

    const result = await definition('start_review_session').runApproved(
      { ...PR, host_id: HOME },
      { ...context, approvalId: 'approval-1', ...watch(approvedWriteFake()) },
      new AbortController().signal,
    );

    const [start] = dispatched() as StartReviewSessionCommand[];
    expect(start).toBeInstanceOf(StartReviewSessionCommand);
    expect(start).toMatchObject({ hostId: HOME, idempotencyKey: 'bot:approval:approval-1' });
    expect(result.sessionId).toBe('session-1');
    expect(watches.follow).toHaveBeenCalledWith(expect.anything(), 'session-1', 'first_task');
    expect(result.content).toContain('You are subscribed to it.');
  });
});

describe('BotPullRequestToolsFactory under Full access', () => {
  it('posts a conversation comment without path and a line comment with one', async () => {
    const { call, dispatched } = setup('full');

    await call('comment_on_pull_request', { ...PR, body: 'Looks good' });
    await call('comment_on_pull_request', { ...PR, body: 'Nit', path: 'src/a.ts', line: 3 });

    const [conversation, line] = dispatched();
    expect(conversation).toBeInstanceOf(AddPullRequestConversationCommentCommand);
    expect(conversation).toMatchObject({ scope: owner, body: 'Looks good' });
    expect(line).toBeInstanceOf(AddPullRequestCommentCommand);
    expect(line).toMatchObject({
      comment: { path: 'src/a.ts', line: 3, side: 'RIGHT', body: 'Nit' },
    });
  });

  it('submits the review the bot chose, never approve-and-merge', async () => {
    const { call, dispatched } = setup('full');

    await call('review_pull_request', { ...PR, verdict: 'request_changes', body: 'Add a test' });
    const merging = await call('review_pull_request', { ...PR, verdict: 'approve_and_merge' });

    expect(dispatched()).toHaveLength(1);
    expect(dispatched()[0]).toBeInstanceOf(SubmitPullRequestReviewCommand);
    expect(dispatched()[0]).toMatchObject({
      review: { verdict: 'request_changes', body: 'Add a test', comments: [] },
    });
    expect(merging.isError).toBe(true);
  });

  it('holds a review to its words and its comments, submitting nothing past a limit', async () => {
    const { call, dispatched } = setup('full');
    const comment = (length: number) => ({ path: 'src/a.ts', line: 1, body: 'a'.repeat(length) });
    const review = (over: number) => ({
      ...PR,
      verdict: 'comment',
      body: 'a'.repeat(65_000 + over),
      comments: [comment(65_000 + over), ...Array.from({ length: 49 + over }, () => comment(4))],
    });

    const past = await call('review_pull_request', review(1));
    expect(past.isError).toBe(true);
    expect(past.content).toMatch(/^Invalid input: body: .*; comments\.0\.body: .*; comments: /);
    expect(dispatched()).toEqual([]);

    const held = await call('review_pull_request', review(0));
    expect(held.isError).toBe(false);
    expect(dispatched()).toHaveLength(1);
  });

  it('refuses a review session with no host to run on, starting nothing', async () => {
    const { call, dispatched } = setup('full', () => pull(), null);

    const result = await call('start_review_session', PR);

    expect(result).toMatchObject({ isError: true, content: expect.stringContaining('list_hosts') });
    expect(dispatched()).toEqual([]);
  });
});

describe('record_ci_findings', () => {
  const finding = {
    check: 'unit',
    root_cause: 'The parser rejects an empty date.',
    relation: 'this_change',
    flake: 'real',
    action: 'fix_here',
    next: 'Accept an empty date in parseDate.',
    confidence: 'high',
    evidence: ['src/date.ts:12 throws on ""'],
  };

  it('files the findings as the owner and the bot, without a card, and says on which commit', async () => {
    const { call, approvals, dispatched } = setup('auto');
    // The schema is the one place a finding is trimmed: the command gets it as stored.
    const padded = { ...finding, check: ' unit ', root_cause: ` ${finding.root_cause}\n` };
    const result = await call('record_ci_findings', { ...PR, findings: [padded] });
    expect(result.isError).toBeFalsy();
    expect(result.content).toBe(
      "Recorded 1 finding on #412 at a1b2c3d: unit. The person sees them with the pull request's checks; a push leaves them on the commit before.",
    );
    expect(approvals.request).not.toHaveBeenCalled();
    expect(dispatched()).toEqual([
      expect.objectContaining({
        scope: owner,
        botId: 'bot-1',
        address: {
          kind: 'installation',
          installationId: INSTALLATION,
          githubRepoId: 7,
          number: 412,
        },
        findings: [
          {
            check: 'unit',
            rootCause: 'The parser rejects an empty date.',
            relation: 'this_change',
            flake: 'real',
            action: 'fix_here',
            next: 'Accept an empty date in parseDate.',
            confidence: 'high',
            evidence: ['src/date.ts:12 throws on ""'],
          },
        ],
      }),
    ]);
  });

  it('answers a finding without evidence as an error the model can correct, filing nothing', async () => {
    const { call, dispatched } = setup('auto');
    const result = await call('record_ci_findings', {
      ...PR,
      findings: [{ ...finding, evidence: [] }],
    });
    expect(result.isError).toBe(true);
    expect(dispatched()).toEqual([]);
  });
});
