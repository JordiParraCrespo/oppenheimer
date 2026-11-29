import type { ConfigService } from '@nestjs/config';
import type { QueryBus } from '@nestjs/cqrs';
import { Some } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import type { InboundEventLookupPort } from '../../inbound-events/application/inbound-event-lookup.port';
import { FindBranchSessionBotsQuery } from '../../sessions/queries/find-branch-session-bots/find-branch-session-bots.query';
import { AutomationLimitsResolver } from '../application/automation-limits.resolver';
import { BranchSessionBotsResolver } from '../application/branch-session-bots.resolver';
import type { AutomationRunMapper } from '../automation-run.mapper';
import { FireEventTriggersCommand } from '../commands/fire-event-triggers/fire-event-triggers.command';
import { FireEventTriggersCommandHandler } from '../commands/fire-event-triggers/fire-event-triggers.command-handler';
import type { AutomationRepositoryPort } from '../database/automation.repository.port';
import type { AutomationRunRepositoryPort } from '../database/automation-run.repository.port';
import type { AutomationSettingsRepositoryPort } from '../database/automation-settings.repository.port';
import { AutomationEntity } from '../domain/automation.entity';
import type { AutomationRunEntity } from '../domain/automation-run.entity';
import { triggerFromInput } from '../domain/trigger-config.policy';

const now = new Date('2026-09-27T10:00:00Z');

function watching(name: string) {
  const automation = AutomationEntity.createNew({
    organizationId: 'org-1',
    projectId: 'project-1',
    ownerUserId: 'user-1',
    name,
    revision: {
      place: 'host',
      hostId: 'host-1',
      agent: 'claude-code',
      model: 'claude-sonnet-5',
      permission: 'auto',
      effort: null,
      prompt: 'Review the pull request.',
      repositories: [{ installationId: 'inst-1', githubRepoId: '101', fullName: 'acme/atlas' }],
      createdByUserId: 'user-1',
    },
    triggers: [
      triggerFromInput(
        {
          source: 'github',
          event: 'pr_opened',
          repositories: [101],
          filter: { op: 'equals', value: 'main' },
        },
        0,
      ),
    ],
    active: true,
    now,
  });
  return { automation, trigger: automation.triggers[0] };
}

function routine(botId: string) {
  const automation = AutomationEntity.createRoutine({
    organizationId: 'org-1',
    ownerUserId: 'user-1',
    botId,
    name: `Review for ${botId}`,
    prompt: 'Review every new pull request.',
    triggers: [
      triggerFromInput(
        {
          source: 'github',
          event: 'pr_opened',
          repositories: [101],
          filter: { op: 'equals', value: 'main' },
        },
        0,
      ),
    ],
    active: true,
    credentialScopes: null,
    now,
  });
  return { automation, trigger: automation.triggers[0] };
}

function command(
  actorIsOwnApp = false,
  branch = 'feature/x',
  head: { fork: boolean; headRepoId: number | null } = { fork: false, headRepoId: 101 },
  authorAssociation: string | null = 'OWNER',
) {
  return new FireEventTriggersCommand({
    organizationId: 'org-1',
    inboundEventId: 'event-1',
    source: 'github',
    eventType: 'pr_opened',
    subjectRef: '101',
    externalId: 'delivery-1',
    actorIsOwnApp,
    attributes: { baseBranch: 'main', branch, ...head, authorAssociation },
    metadata: { correlationId: 'delivery-corr' },
  });
}

function issueWatcher() {
  const automation = AutomationEntity.createNew({
    organizationId: 'org-1',
    projectId: 'project-1',
    ownerUserId: 'user-1',
    name: 'Triage',
    revision: {
      place: 'host',
      hostId: 'host-1',
      agent: 'claude-code',
      model: 'claude-sonnet-5',
      permission: 'auto',
      effort: null,
      prompt: 'Triage the issue.',
      repositories: [{ installationId: 'inst-1', githubRepoId: '101', fullName: 'acme/atlas' }],
      createdByUserId: 'user-1',
    },
    triggers: [
      triggerFromInput(
        { source: 'github', event: 'issue_opened', repositories: [101], filter: { op: 'any' } },
        0,
      ),
    ],
    active: true,
    now,
  });
  return { automation, trigger: automation.triggers[0] };
}

function issueOpened(authorAssociation: string | undefined) {
  return new FireEventTriggersCommand({
    organizationId: 'org-1',
    inboundEventId: 'event-2',
    source: 'github',
    eventType: 'issue_opened',
    subjectRef: '101',
    externalId: 'delivery-2',
    actorIsOwnApp: false,
    attributes: {
      number: 7,
      isPullRequest: false,
      ...(authorAssociation ? { authorAssociation } : {}),
    },
    metadata: { correlationId: 'delivery-corr' },
  });
}

function setup(
  recent: { automation: number; workspace: number },
  candidates: { automation: AutomationEntity; trigger: AutomationEntity['triggers'][number] }[] = [
    watching('One'),
    watching('Two'),
    watching('Three'),
  ],
  branchBots: string[] = [],
) {
  const automations = {
    findEventCandidates: vi.fn(async () => candidates),
  } as unknown as AutomationRepositoryPort;
  const decided: AutomationRunEntity[] = [];
  const fireUnderCaps = vi.fn(
    async (
      _organizationId: string,
      _automationId: string,
      _since: Date,
      decide: (counted: { automation: number; workspace: number }) => AutomationRunEntity,
    ) => {
      const run = decide(recent);
      decided.push(run);
      return { run, runId: run.id, inserted: true };
    },
  );
  const runs = { fireUnderCaps } as unknown as AutomationRunRepositoryPort;
  const events = {
    findOne: vi.fn(async () => Some({ subject: { name: 'acme/atlas' } })),
  } as unknown as InboundEventLookupPort;
  const find = vi.fn(async () => ({ maxRunsPerWorkspaceHour: 7 }));
  const settings: AutomationSettingsRepositoryPort = { find, upsert: vi.fn() };
  const config = { get: () => undefined } as unknown as ConfigService;
  const mapper = {
    eventViewOf: () => ({
      type: 'pr_opened',
      source: 'github',
      subjectRef: '101',
      subjectName: 'acme/atlas',
      actorLogin: 'octocat',
      attributes: {},
      context: {},
    }),
  } as unknown as AutomationRunMapper;
  const queryBus = {
    execute: vi.fn(async () => branchBots),
  } as unknown as QueryBus & { execute: ReturnType<typeof vi.fn> };
  const handler = new FireEventTriggersCommandHandler(
    automations,
    runs,
    events,
    new AutomationLimitsResolver(settings, config),
    mapper,
    new BranchSessionBotsResolver(queryBus),
  );
  return { handler, candidates, fireUnderCaps, find, decided, queryBus };
}

describe('FireEventTriggersCommandHandler', () => {
  it("reads the workspace's settings once, however many automations match", async () => {
    vi.useFakeTimers({ now, toFake: ['Date'] });
    try {
      const { handler, candidates, fireUnderCaps, find } = setup({ automation: 0, workspace: 0 });
      expect(await handler.execute(command())).toBe(3);
      expect(find).toHaveBeenCalledTimes(1);
      expect(find).toHaveBeenCalledWith('org-1');
      expect(fireUnderCaps).toHaveBeenCalledTimes(3);
      for (const [index, call] of fireUnderCaps.mock.calls.entries()) {
        expect(call[0]).toBe('org-1');
        expect(call[1]).toBe(candidates[index].automation.id);
        expect(call[2].toISOString()).toBe('2026-09-27T09:00:00.000Z');
        // The dispatch it stages stays traceable to the delivery's correlation id.
        expect(call[4]).toBe('delivery-corr');
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('builds the run from the count read under the lock, against the saved cap', async () => {
    const { handler, decided } = setup({ automation: 0, workspace: 7 });
    expect(await handler.execute(command())).toBe(0);
    expect(decided.map((run) => run.skipReason)).toEqual([
      'workspace_rate_limited',
      'workspace_rate_limited',
      'workspace_rate_limited',
    ]);
  });

  it("records our own App's event as a skip before the caps are weighed", async () => {
    // At the workspace cap, so the rate guard would refuse too: the loop guard wins.
    const { handler, decided } = setup({ automation: 0, workspace: 7 });
    expect(await handler.execute(command(true))).toBe(0);
    expect(decided.map((run) => run.skipReason)).toEqual(['own_event', 'own_event', 'own_event']);
  });

  it("skips a bot's routine for a pull request on the branch of a session that bot started", async () => {
    // Regression: the session opens its pull request with `gh` as the owner, so
    // the loop guard sees a person, and the routine woke its own bot to review
    // its own work, round and round until the hourly cap.
    const own = routine('bot-1');
    const other = routine('bot-2');
    const plain = watching('Plain');
    const { handler, decided, queryBus } = setup(
      { automation: 0, workspace: 0 },
      [own, other, plain],
      ['bot-1'],
    );
    expect(await handler.execute(command(false, 'opp/fix-login'))).toBe(2);
    expect(decided.map((run) => [run.automationId, run.skipReason])).toEqual([
      [own.automation.id, 'own_session_event'],
      [other.automation.id, null],
      [plain.automation.id, null],
    ]);
    expect(queryBus.execute).toHaveBeenCalledTimes(1);
    expect(queryBus.execute.mock.calls[0][0]).toEqual(
      new FindBranchSessionBotsQuery({
        organizationId: 'org-1',
        githubRepoId: '101',
        repositoryFullName: 'acme/atlas',
        branch: 'opp/fix-login',
      }),
    );
  });

  it('asks nothing of the sessions when no routine is among the matches', async () => {
    const { handler, queryBus } = setup({ automation: 0, workspace: 0 });
    expect(await handler.execute(command())).toBe(3);
    expect(queryBus.execute).not.toHaveBeenCalled();
  });

  it("fires a bot's routine for a fork's pull request, whatever its branch is called", async () => {
    // A fork's branch is the fork's, not the base repository's: a bot session's
    // branch name reused on a fork must not hide someone else's pull request.
    const own = routine('bot-1');
    const { handler, decided, queryBus } = setup({ automation: 0, workspace: 0 }, [own], ['bot-1']);
    expect(
      await handler.execute(command(false, 'opp/fix-login', { fork: true, headRepoId: 202 })),
    ).toBe(1);
    expect(decided.map((run) => run.skipReason)).toEqual([null]);
    expect(queryBus.execute).not.toHaveBeenCalled();
  });

  it('skips its own pull request inside a repository that is itself a fork', async () => {
    // Regression: GitHub marks the head `fork` whenever its repository is a
    // fork, so keying on that flag let the loop back in for owners who work in
    // their fork. The head's repository is the event's own here.
    const own = routine('bot-1');
    const { handler, decided } = setup({ automation: 0, workspace: 0 }, [own], ['bot-1']);
    expect(
      await handler.execute(command(false, 'opp/fix-login', { fork: true, headRepoId: 101 })),
    ).toBe(0);
    expect(decided.map((run) => run.skipReason)).toEqual(['own_session_event']);
  });

  it("starts no run and stages nothing for a stranger's issue on a public repository", async () => {
    // Regression (security review E): anyone can open an issue on a public
    // repository, and the issue's text reached an agent on the owner's host.
    const { handler, fireUnderCaps } = setup({ automation: 0, workspace: 0 }, [issueWatcher()]);
    expect(await handler.execute(issueOpened('NONE'))).toBe(0);
    expect(await handler.execute(issueOpened('CONTRIBUTOR'))).toBe(0);
    expect(fireUnderCaps).not.toHaveBeenCalled();
  });

  it("starts a run for an insider's issue", async () => {
    const { handler, decided } = setup({ automation: 0, workspace: 0 }, [issueWatcher()]);
    expect(await handler.execute(issueOpened('COLLABORATOR'))).toBe(1);
    expect(decided.map((run) => run.skipReason)).toEqual([null]);
  });

  it('starts nothing for an issue that carries no association, failing closed', async () => {
    const { handler, fireUnderCaps } = setup({ automation: 0, workspace: 0 }, [issueWatcher()]);
    expect(await handler.execute(issueOpened(undefined))).toBe(0);
    expect(fireUnderCaps).not.toHaveBeenCalled();
  });

  it("starts nothing for a stranger's pull request from a fork", async () => {
    const { handler, fireUnderCaps } = setup({ automation: 0, workspace: 0 });
    expect(
      await handler.execute(
        command(false, 'patch-1', { fork: true, headRepoId: 202 }, 'FIRST_TIME_CONTRIBUTOR'),
      ),
    ).toBe(0);
    expect(fireUnderCaps).not.toHaveBeenCalled();
  });
});

describe('a routine watching Slack channels', () => {
  const ACCOUNT = '7d3f0f44-5d0e-4c55-9a1f-2a8c0f7e1b10';

  function slackRoutine(config: { author?: string; threadReplies?: boolean } = {}) {
    const automation = AutomationEntity.createRoutine({
      organizationId: 'org-1',
      ownerUserId: 'user-1',
      botId: 'bot-1',
      name: 'Watch #alerts',
      prompt: 'Look at each alert.',
      triggers: [
        triggerFromInput(
          {
            source: 'slack',
            event: 'channel_message',
            channels: ['C0ALERTS'],
            author: config.author ?? null,
            threadReplies: config.threadReplies ?? false,
          },
          0,
          ACCOUNT,
        ),
      ],
      active: true,
      credentialScopes: null,
      now,
    });
    return { automation, trigger: automation.triggers[0] };
  }

  function message(attributes: { author?: string; threadReply?: boolean; ts?: string } = {}) {
    const ts = attributes.ts ?? '1790000000.000100';
    return new FireEventTriggersCommand({
      organizationId: 'org-1',
      inboundEventId: 'event-slack',
      source: 'slack',
      eventType: 'channel_message',
      subjectRef: `${ACCOUNT}:C0ALERTS`,
      externalId: `${ACCOUNT}:C0ALERTS:${ts}`,
      actorIsOwnApp: false,
      attributes: {
        author: attributes.author ?? 'U0ALICE',
        channel: 'C0ALERTS',
        threadReply: attributes.threadReply ?? false,
      },
      metadata: { correlationId: 'slack-corr' },
    });
  }

  it('fires one run for a message in a watched channel, keyed by the message', async () => {
    const { handler, decided } = setup({ automation: 0, workspace: 0 }, [slackRoutine()]);
    expect(await handler.execute(message())).toBe(1);
    expect(decided).toHaveLength(1);
    expect(decided[0].causeKey).toBe(`event:slack:${ACCOUNT}:C0ALERTS:1790000000.000100`);
  });

  it('queues nothing for a retry of a message that already fired', async () => {
    const { handler, fireUnderCaps } = setup({ automation: 0, workspace: 0 }, [slackRoutine()]);
    expect(await handler.execute(message())).toBe(1);
    // The run's unique cause key: the second insert of the same message is refused.
    fireUnderCaps.mockImplementationOnce(async (_org, _id, _since, decide) => {
      const run = decide({ automation: 0, workspace: 0 });
      return { run, runId: run.id, inserted: false };
    });
    expect(await handler.execute(message())).toBe(0);
  });

  it('fires nothing for a channel no routine watches', async () => {
    const { handler, fireUnderCaps } = setup({ automation: 0, workspace: 0 }, []);
    expect(await handler.execute(message())).toBe(0);
    expect(fireUnderCaps).not.toHaveBeenCalled();
  });

  it("fires only on its author's messages when it names one", async () => {
    const { handler, fireUnderCaps } = setup({ automation: 0, workspace: 0 }, [
      slackRoutine({ author: 'U0ALICE' }),
    ]);
    expect(await handler.execute(message({ author: 'U0MALLORY' }))).toBe(0);
    expect(fireUnderCaps).not.toHaveBeenCalled();
    expect(await handler.execute(message({ author: 'U0ALICE' }))).toBe(1);
  });

  it('leaves a thread reply out unless the routine asks for replies', async () => {
    const off = setup({ automation: 0, workspace: 0 }, [slackRoutine()]);
    expect(await off.handler.execute(message({ threadReply: true }))).toBe(0);
    expect(off.fireUnderCaps).not.toHaveBeenCalled();

    const on = setup({ automation: 0, workspace: 0 }, [slackRoutine({ threadReplies: true })]);
    expect(await on.handler.execute(message({ threadReply: true }))).toBe(1);
  });
});
