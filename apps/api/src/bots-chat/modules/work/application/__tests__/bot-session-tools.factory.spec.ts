import { ConfigService } from '@nestjs/config';
import { emptyScope } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import {
  type BotId,
  FIELD_BOUNDS,
  type HostId,
  type OrganizationId,
  type ProjectId,
  type SessionId,
  type UserId,
} from '@oppenheimer/shared';
import { testId } from '../../../../../__tests__/ids.spec-support';
import { commandBusFake, queryBusFake } from '../../../../../__tests__/nest-fakes.spec-support';
import { watchUnexpectedCalls } from '../../../../../__tests__/port-fake.spec-support';
import { FindHostQuery } from '../../../../../hosts/queries/find-host/find-host.query';
import { FindProjectQuery } from '../../../../../projects/queries/find-project/find-project.query';
import { AnswerSessionDecisionCommand } from '../../../../../sessions/commands/answer-session-decision/answer-session-decision.command';
import { CloseSessionCommand } from '../../../../../sessions/commands/close-session/close-session.command';
import { CreateSessionCommand } from '../../../../../sessions/commands/create-session/create-session.command';
import { RestartSessionCommand } from '../../../../../sessions/commands/restart-session/restart-session.command';
import { SendSessionPromptCommand } from '../../../../../sessions/commands/send-session-prompt/send-session-prompt.command';
import { StartCloudSessionCommand } from '../../../../../sessions/commands/start-cloud-session/start-cloud-session.command';
import { StopSessionCommand } from '../../../../../sessions/commands/stop-session/stop-session.command';
import { SessionCloudRunEntity } from '../../../../../sessions/domain/cloud/session-cloud-run.entity';
import { SESSION_EVENT_KINDS } from '../../../../../sessions/domain/session-state.policy';
import type { SessionTurnFold } from '../../../../../sessions/domain/transcript/session-turn.policy';
import { WorkSessionEntity } from '../../../../../sessions/domain/work-session.entity';
import { FindSessionQuery } from '../../../../../sessions/queries/find-session/find-session.query';
import { LinkTaskSessionCommand } from '../../../../../tasks/commands/link-task-session/link-task-session.command';
import { FindTaskQuery } from '../../../../../tasks/queries/find-task/find-task.query';
import { approvedWriteFake } from '../../../../__tests__/bots-chat-collaborators.spec-support';
import { CALL_CLOCK } from '../../../../__tests__/call-clock.spec-support';
import { codedReason } from '../../../../__tests__/coded-reason.spec-support';
import type { BotApprovalRequesterPort } from '../../../../application/approvals/bot-approval-requester.port';
import type { BotToolContext } from '../../../../application/tools/bot-tool.factory';
import { BOT_APPROVAL_RESULT_MAX } from '../../../../domain/approvals/bot-approval.entity';
import { BotToolPermissionEntity } from '../../../../domain/approvals/bot-tool-permission.entity';
import {
  NO_PERMISSIONS,
  permissionsOf,
} from '../../../../domain/approvals/bot-tool-permission.policy';
import {
  STEP_OUTCOME_DATA_KEY,
  stepOutcomeOfData,
} from '../../../../domain/messages/bot-step-outcome.policy';
import { BotTurnBudget } from '../../../../domain/turns/bot-turn-budget.policy';
import { botSessionWatchResolverFake } from '../../__tests__/work-collaborators.spec-support';
import { BotSessionLinkResolver } from '../sessions/bot-session-link.resolver';
import { BotSessionStartResolver } from '../sessions/bot-session-start.resolver';
import { BotSessionToolsFactory } from '../sessions/bot-session-tools.factory';
import { BotSessionWaitResolver } from '../sessions/bot-session-wait.resolver';
import type { BotSessionWatchResolver } from '../sessions/bot-session-watch.resolver';

const watch = watchUnexpectedCalls();

/**
 * Starting, prompting, answering and stopping sessions reach the owner's
 * machines, so they ask:
 * under Auto nothing is dispatched, a card is raised that names the
 * agent, the host, the repository and the task, and the model is told;
 * under Full access the sessions' own commands run in the owner's scope,
 * the session marked as the bot's, and the same call in the same turn
 * starts one session. The commands themselves are the sessions module's.
 */
const owner = emptyScope(testId('owner-1'), testId('org-1'));
const HOME = testId<HostId>('11111111-1111-4111-8111-111111111111');
const PROJECT = testId<ProjectId>('22222222-2222-4222-8222-222222222222');
const INSTALLATION = '44444444-4444-4444-8444-444444444444';

const context = (
  permission: BotToolContext['permission'],
  approvals: BotApprovalRequesterPort,
  conversationId = 'bot-1',
): BotToolContext => ({
  owner,
  organizationId: testId('org-1'),
  botId: testId('bot-1'),
  conversationId,
  turnId: 'turn-1',
  homeHostId: HOME,
  timeZone: 'UTC',
  permission,
  permissions: NO_PERMISSIONS,
  approvals,
  budget: new BotTurnBudget(),
  clock: CALL_CLOCK,
  credentialScopes: null,
});

const project = {
  id: PROJECT,
  name: 'XRP Mobile',
  defaultHostId: null,
  defaultAgent: null,
  repositories: [
    {
      installationId: INSTALLATION,
      githubRepoId: '42',
      repositoryFullName: 'acme/xrp-mobile',
      baseBranch: 'main',
      isDefault: true,
    },
  ],
};

/** A running session whose agent waits on a permission dialog. */
function blockedSession(): WorkSessionEntity {
  const session = WorkSessionEntity.request({
    organizationId: testId('org-1'),
    projectId: PROJECT,
    createdByUserId: testId('owner-1'),
    hostId: HOME,
    slug: 'swift-wren-7gyezw',
    agent: 'claude-code',
  });
  const at = new Date();
  session.recordEvents([
    { seq: 1, kind: SESSION_EVENT_KINDS.STARTED, payload: {}, occurredAt: at },
    { seq: 2, kind: SESSION_EVENT_KINDS.NAMED, payload: { name: 'Fix login' }, occurredAt: at },
    {
      seq: 3,
      kind: SESSION_EVENT_KINDS.AGENT_DECISION,
      payload: {
        decision: {
          kind: 'permission',
          id: 'perm-1',
          title: 'Do you want to proceed?',
          detail: 'pnpm test',
          options: [{ label: 'Yes' }, { label: 'No' }],
        },
      },
      occurredAt: at,
    },
  ]);
  return session;
}

/** A running session whose agent asks to delete a folder recursively. */
function destructiveSession(): WorkSessionEntity {
  const session = blockedSession();
  session.recordEvents([
    {
      seq: 4,
      kind: SESSION_EVENT_KINDS.AGENT_DECISION,
      payload: {
        decision: {
          kind: 'permission',
          id: 'perm-2',
          title: 'Do you want to proceed?',
          detail: 'Bash command\n  rm -rf ./node_modules ../shared',
          options: [
            { label: 'Yes' },
            { label: "Yes, and don't ask again for rm commands" },
            { label: 'No, and tell Claude what to do differently (esc)' },
          ],
        },
      },
      occurredAt: new Date(),
    },
  ]);
  return session;
}

/** A session a bot started whose host could not start it: this bot (`bot-1`) by default. */
function failedBotSession(botId = testId<BotId>('bot-1')): WorkSessionEntity {
  const session = WorkSessionEntity.request({
    organizationId: testId('org-1'),
    projectId: PROJECT,
    createdByUserId: testId('owner-1'),
    hostId: HOME,
    slug: 'grey-finch-4m2p8x',
    agent: 'claude-code',
    name: 'Bump deps',
    origin: 'bot',
    botId,
  });
  session.recordEvents([
    {
      seq: 1,
      kind: SESSION_EVENT_KINDS.FAILED,
      payload: { reason: 'worktree_failed' },
      occurredAt: new Date(),
    },
  ]);
  return session;
}

/** A session Cursor launched on the owner's key, its agent's page at Cursor. */
function cursorSession(): WorkSessionEntity {
  return WorkSessionEntity.requestCloud({
    id: testId('session-1'),
    cloudRun: SessionCloudRunEntity.launched(
      {
        organizationId: testId('org-1'),
        sessionId: testId('session-1'),
        provider: 'cursor',
        externalId: 'bc-session-1',
        url: 'https://cursor.com/agents?id=bc-session-1',
        repositoryUrl: 'https://github.com/acme/xrp-mobile',
        run: {
          runId: 'run-1',
          status: 'starting',
          branch: null,
          pullRequestUrl: null,
          summary: null,
        },
      },
      new Date(),
    ),
    organizationId: testId('org-1'),
    projectId: PROJECT,
    createdByUserId: testId('owner-1'),
    slug: 'calm-heron-2k8d4q',
    agent: 'cursor',
  });
}

/** A cloud session its host has started, or not yet when `cloudSessionId` is null. */
function cloudSession(
  cloudSessionId: string | null,
  agent: 'claude-code' | 'codex' = 'claude-code',
  origin: 'person' | 'bot' = 'person',
): WorkSessionEntity {
  const session = WorkSessionEntity.request({
    organizationId: testId('org-1'),
    projectId: PROJECT,
    createdByUserId: testId('owner-1'),
    hostId: HOME,
    slug: 'bold-otter-3f9a7k',
    agent,
    place: 'cloud',
    origin,
    ...(origin === 'bot' ? { botId: testId('bot-1') } : {}),
  });
  if (cloudSessionId) {
    session.recordEvents([
      {
        seq: 1,
        kind: SESSION_EVENT_KINDS.STARTED,
        payload: { agentSessionId: cloudSessionId, checkouts: [] },
        occurredAt: new Date(),
      },
    ]);
  }
  return session;
}

function setup(
  permission: BotToolContext['permission'],
  conversationId = 'bot-1',
  extra: Partial<BotToolContext> = {},
) {
  const session = blockedSession();
  const queryBus = {
    execute: vi.fn(async (query: unknown): Promise<unknown> => {
      if (query instanceof FindHostQuery) return { host: { name: 'build-02' }, online: true };
      if (query instanceof FindSessionQuery) return session;
      return project;
    }),
  };
  const approvals = {
    request: vi.fn<BotApprovalRequesterPort['request']>(async () => ({
      status: 'requested',
      approvalId: 'approval-1',
    })),
  };
  const commandBus = {
    // A prompt or an answer comes back with the log entry it was recorded as.
    execute: vi.fn(
      async (
        _command: unknown,
      ): Promise<{ sessionId: SessionId; hints: string[]; seq?: number; settled?: true }> => ({
        sessionId: testId('session-1'),
        hints: [],
        seq: 7,
      }),
    ),
  };
  const watches = {
    follow: vi.fn<BotSessionWatchResolver['follow']>(async (_context, _sessionId, from, watch) => {
      if (watch === false) return 'You are not watching it.';
      return from === 'first_task' ? 'You are subscribed to it.' : 'You follow its task.';
    }),
  };
  const factory = new BotSessionToolsFactory(
    queryBusFake(queryBus.execute),
    commandBusFake(commandBus.execute),
    botSessionWatchResolverFake(watches),
    new BotSessionStartResolver(
      queryBusFake(queryBus.execute),
      commandBusFake(commandBus.execute),
      botSessionWatchResolverFake(watches),
      new BotSessionWaitResolver(queryBusFake(queryBus.execute)),
      new BotSessionLinkResolver(
        new ConfigService({ 'app.frontendUrl': 'https://console.example' }),
      ),
    ),
  );
  const call = (name: string, input: unknown) => {
    const definition = factory.definitions().find((candidate) => candidate.name === name);
    if (!definition) throw new Error(`no tool ${name}`);
    return definition
      .bind({ ...context(permission, approvals, conversationId), ...extra })
      .run(input, { signal: new AbortController().signal });
  };
  const definitions = (name: string) => {
    const definition = factory.definitions().find((candidate) => candidate.name === name);
    if (!definition) throw new Error(`no tool ${name}`);
    return definition;
  };
  return { queryBus, commandBus, approvals, watches, call, session, definitions };
}

describe('BotSessionToolsFactory', () => {
  it('asks first under Auto: a card naming the agent, host, repository and task, nothing started', async () => {
    const { commandBus, approvals, call } = setup('auto');
    const result = await call('sessions_start', {
      where: 'host',
      task: 'Fix the test',
      project_id: PROJECT,
    });
    expect(approvals.request).toHaveBeenCalledWith({
      organizationId: 'org-1',
      botId: 'bot-1',
      turnId: 'turn-1',
      tool: 'sessions_start',
      input: { where: 'host', task: 'Fix the test', project_id: PROJECT },
      summary:
        'Start Claude Code on build-02 in acme/xrp-mobile, and hear back when it ends: Fix the test',
      subject: { kind: 'project', key: PROJECT, label: 'XRP Mobile' },
      sharesOutside: false,
      perCallOnly: false,
      because: null,
    });
    expect(result.content).toContain('End your turn now');
    expect(commandBus.execute).not.toHaveBeenCalled();
  });

  it('offers no standing yes for a start outside any project', async () => {
    const { approvals, call, queryBus } = setup('auto');
    await call('sessions_start', { where: 'host', task: 'Tidy up', folder: '/srv/app' });
    expect(approvals.request.mock.calls[0][0].subject).toBeNull();
    expect(
      queryBus.execute.mock.calls.filter(([query]) => query instanceof FindProjectQuery),
    ).toEqual([]);
  });

  it('still names a project the owner cannot read on the card, by its id', async () => {
    const { queryBus, approvals, call } = setup('auto');
    queryBus.execute.mockImplementation(async (query: unknown) => {
      if (query instanceof FindHostQuery) return { host: { name: 'build-02' }, online: true };
      throw new Error('PROJECTS_001');
    });
    await call('sessions_start', { where: 'host', task: 'Upgrade', project_id: PROJECT });
    expect(approvals.request.mock.calls[0][0].summary).toBe(
      `Start Claude Code on build-02 in project ${PROJECT}, and hear back when it ends: Upgrade`,
    );
  });

  it('starts the agent in the project’s default repository on the home host, as the owner, marked as the bot’s', async () => {
    const { commandBus, call } = setup('full');
    const result = await call('sessions_start', {
      where: 'host',
      task: 'Fix the failing test',
      project_id: PROJECT,
    });
    const command = commandBus.execute.mock.calls[0][0] as CreateSessionCommand;
    expect(command).toBeInstanceOf(CreateSessionCommand);
    expect(command).toMatchObject({ scope: owner, userId: 'owner-1', origin: 'bot' });
    expect(command.input).toMatchObject({
      hostId: HOME,
      agent: 'claude-code',
      projectId: PROJECT,
      prompt: 'Fix the failing test',
      checkouts: [{ installationId: INSTALLATION, githubRepoId: 42, baseBranch: 'main' }],
      cwdGithubRepoId: 42,
    });
    expect(command.idempotencyKey).toMatch(/^bot:turn-1:[0-9a-f]{32}$/);
    expect(result.content).toContain('Started session session-1');
    // The chat links to the session from this, not from the words.
    expect(result.data).toEqual({ sessionId: 'session-1' });
  });

  // The regression: a session started from WhatsApp left the person with
  // no way in, its Open session button drawn only in the console.
  it('gives a WhatsApp turn the started session’s console link to write; the console’s answer stays without it', async () => {
    const inChannel = await setup('full', 'whatsapp-chat-1').call('sessions_start', {
      where: 'host',
      task: 'Research',
      project_id: PROJECT,
    });
    expect(inChannel.content).toContain('https://console.example/sessions/session-1');
    expect(inChannel.data).toEqual({ sessionId: 'session-1' });
    const inConsole = await setup('full').call('sessions_start', {
      where: 'host',
      task: 'Research',
      project_id: PROJECT,
    });
    expect(inConsole.content).not.toContain('https://console.example');
  });

  it('subscribes the bot to the session it started, and says so in its answer', async () => {
    const { watches, call } = setup('full');
    const result = await call('sessions_start', {
      where: 'host',
      task: 'Research',
      project_id: PROJECT,
    });
    expect(watches.follow).toHaveBeenCalledWith(
      expect.objectContaining({ turnId: 'turn-1' }),
      'session-1',
      'first_task',
      undefined,
    );
    expect(result.content).toContain('You are subscribed to it.');
  });

  it('starts without a watch when asked not to', async () => {
    const { watches, call } = setup('full');
    const unwatched = await call('sessions_start', {
      where: 'host',
      task: 'A',
      project_id: PROJECT,
      watch: false,
    });
    expect(watches.follow).toHaveBeenCalledWith(
      expect.anything(),
      'session-1',
      'first_task',
      false,
    );
    expect(unwatched.content).toContain('You are not watching it');
  });

  it('gives the same call in the same turn the same idempotency key', async () => {
    const { commandBus, call } = setup('full');
    await call('sessions_start', { where: 'host', task: 'Same', project_id: PROJECT });
    await call('sessions_start', { where: 'host', task: 'Same', project_id: PROJECT });
    const [first, second] = commandBus.execute.mock.calls.map(
      ([command]) => (command as CreateSessionCommand).idempotencyKey,
    );
    expect(first).toBe(second);
  });

  // The regression: a bot that had just created a project called sessions_start
  // for its repository without project_id. The refusal came only after the
  // owner approved the card, in another turn, with no way forward in its words.
  describe('a call that names nowhere to work', () => {
    it('is refused in the same turn under Auto, before any card, starting nothing and picking no project', async () => {
      const { queryBus, commandBus, approvals, call } = setup('auto');
      const result = await call('sessions_start', { where: 'host', task: 'Fix the test' });
      expect(result.isError).toBe(true);
      expect(result.content).toContain('Nothing was started');
      expect(result.content).toContain('Call sessions_start again in this turn');
      expect(result.content).toContain('ask the person which they mean rather than picking one');
      expect(approvals.request).not.toHaveBeenCalled();
      expect(commandBus.execute).not.toHaveBeenCalled();
      // No project is looked up, so none can be chosen for the bot.
      expect(queryBus.execute).not.toHaveBeenCalled();
    });

    it('names the repository it was given and asks for the project that holds it, picking none', async () => {
      const { queryBus, commandBus, approvals, call } = setup('auto');
      const result = await call('sessions_start', {
        where: 'host',
        task: 'Fix the test',
        repository: 'acme/xrp-mobile',
      });
      expect(result.isError).toBe(true);
      expect(result.content).toContain('repository acme/xrp-mobile was given without a project_id');
      expect(approvals.request).not.toHaveBeenCalled();
      expect(commandBus.execute).not.toHaveBeenCalled();
      expect(queryBus.execute).not.toHaveBeenCalled();
    });

    it('is refused under Full access too, and the retry with the project starts exactly one session', async () => {
      const { commandBus, call } = setup('full');
      const refused = await call('sessions_start', {
        where: 'host',
        task: 'Fix the test',
        repository: 'acme/xrp-mobile',
      });
      expect(refused.isError).toBe(true);
      expect(commandBus.execute).not.toHaveBeenCalled();
      const started = await call('sessions_start', {
        where: 'host',
        task: 'Fix the test',
        repository: 'acme/xrp-mobile',
        project_id: PROJECT,
      });
      expect(started.isError).toBeFalsy();
      expect(started.content).toContain('Started session session-1');
      expect(commandBus.execute).toHaveBeenCalledTimes(1);
      expect((commandBus.execute.mock.calls[0][0] as CreateSessionCommand).input).toMatchObject({
        projectId: PROJECT,
        checkouts: [{ githubRepoId: 42 }],
      });
    });

    it('lets the retry with the project raise its card in the same turn under Auto', async () => {
      const { approvals, call } = setup('auto');
      await call('sessions_start', { where: 'host', task: 'Fix the test' });
      await call('sessions_start', { where: 'host', task: 'Fix the test', project_id: PROJECT });
      expect(approvals.request).toHaveBeenCalledTimes(1);
      expect(approvals.request.mock.calls[0][0].input).toEqual({
        where: 'host',
        task: 'Fix the test',
        project_id: PROJECT,
      });
    });
  });

  it('refuses a repository the project does not hold, as an error naming the ones it does, starting nothing', async () => {
    const { commandBus, call } = setup('full');
    const result = await call('sessions_start', {
      where: 'host',
      task: 'x',
      project_id: PROJECT,
      repository: 'acme/other',
    });
    expect(result.content).toContain('The project has no repository acme/other');
    expect(result.content).toContain('acme/xrp-mobile');
    // An error, so an approved call that refuses ends failed rather than approved.
    expect(result.isError).toBe(true);
    expect(commandBus.execute).not.toHaveBeenCalled();
  });

  // A bot once told its owner "I can't choose the model when I start a
  // session": the tool took no model, so every session ran the host's default.
  it('launches on the model, effort, permission and base branch the person named, the card saying so', async () => {
    const asked = setup('auto');
    await asked.call('sessions_start', {
      where: 'host',
      task: 'Fix the test',
      project_id: PROJECT,
      model: 'Opus 5.5',
      effort: 'high',
      permission: 'full',
      base_branch: 'develop',
    });
    expect(asked.approvals.request.mock.calls[0][0].summary).toBe(
      'Start Claude Code (Opus 5.5, high effort, full access) on build-02 in acme/xrp-mobile from develop, and hear back when it ends: Fix the test',
    );

    const { commandBus, call } = setup('full');
    await call('sessions_start', {
      where: 'host',
      task: 'Fix the test',
      project_id: PROJECT,
      model: 'Opus 5.5',
      effort: 'high',
      permission: 'ask',
      base_branch: 'develop',
    });
    const command = commandBus.execute.mock.calls[0][0] as CreateSessionCommand;
    expect(command.input).toMatchObject({
      launch: { model: 'claude-opus-5-5', effort: 'high', permission: 'ask' },
      checkouts: [{ githubRepoId: 42, baseBranch: 'develop' }],
    });
  });

  // What breaks this: a grant given for sessions at Auto, or the
  // Full access preset, starting an agent with every check off unseen.
  it('asks for a session at full access on a card of its own, offering only this call, under Auto', async () => {
    const { commandBus, approvals, call } = setup('auto');
    await call('sessions_start', {
      where: 'host',
      task: 'x',
      project_id: PROJECT,
      permission: 'full',
    });
    expect(approvals.request).toHaveBeenCalledWith(
      expect.objectContaining({ tool: 'sessions_start', perCallOnly: true }),
    );
    expect(commandBus.execute).not.toHaveBeenCalled();
  });

  it('starts a session at full access without a card under Full access, which raises none', async () => {
    const { commandBus, approvals, call } = setup('full');
    await call('sessions_start', {
      where: 'host',
      task: 'x',
      project_id: PROJECT,
      permission: 'full',
    });
    expect(approvals.request).not.toHaveBeenCalled();
    expect(commandBus.execute).toHaveBeenCalled();
  });

  it('refuses a model the agent does not have before any card, naming the ones it has', async () => {
    const { commandBus, approvals, call } = setup('auto');
    const result = await call('sessions_start', {
      where: 'host',
      task: 'x',
      project_id: PROJECT,
      model: 'gpt-6.1-sol',
    });
    expect(result.isError).toBe(true);
    expect(result.content).toContain('Opus 5.6 (claude-opus-5-6, default)');
    expect(approvals.request).not.toHaveBeenCalled();
    expect(commandBus.execute).not.toHaveBeenCalled();
  });

  // The tool once took 20,000 characters while a session's first prompt holds
  // 2 KiB: a long brief got a card, then failed as "invalid (prompt)".
  describe('the task bound is the session prompt’s', () => {
    const max = FIELD_BOUNDS.prompt.maxBytes;

    it('starts a session with the longest task the tool accepts, in multibyte text too', async () => {
      const { commandBus, call } = setup('full');
      for (const task of ['a'.repeat(max), '€'.repeat(Math.floor(max / 3))]) {
        const result = await call('sessions_start', { where: 'host', task, project_id: PROJECT });
        expect(result.isError).toBeFalsy();
      }
      expect(commandBus.execute).toHaveBeenCalledTimes(2);
    });

    it('refuses a task one byte over as its own input error, before a card or a session', async () => {
      for (const permission of ['auto', 'full'] as const) {
        const { commandBus, approvals, call } = setup(permission);
        const result = await call('sessions_start', {
          where: 'host',
          task: `${'a'.repeat(max - 2)}€`,
          project_id: PROJECT,
        });
        expect(result.isError).toBe(true);
        expect(result.content).toContain(`task: Too long: at most ${max} bytes`);
        expect(approvals.request).not.toHaveBeenCalled();
        expect(commandBus.execute).not.toHaveBeenCalled();
      }
    });
  });

  it('says it is queued when the host is offline', async () => {
    const { commandBus, call } = setup('full');
    commandBus.execute.mockResolvedValueOnce({
      sessionId: testId('session-2'),
      hints: ['host_offline'],
    });
    const result = await call('sessions_start', { where: 'host', task: 'x', folder: '/srv/app' });
    expect(result.content).toContain('The host is offline: the session is queued');
  });

  // What breaks these: a session started for a plan task that the task never
  // shows, or a link that fails taking the started session's answer with it.
  describe('task_id', () => {
    const TASK = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
    const task = { id: TASK, title: 'Fix login', status: 'todo' };

    it('links the session it started to the task, as the console’s Link session does', async () => {
      const { queryBus, commandBus, call } = setup('full');
      const answer = queryBus.execute.getMockImplementation();
      queryBus.execute.mockImplementation(async (query: unknown) =>
        query instanceof FindTaskQuery ? task : answer?.(query),
      );
      const result = await call('sessions_start', {
        where: 'host',
        task: 'Fix the login',
        project_id: PROJECT,
        task_id: TASK,
      });
      const link = commandBus.execute.mock.calls
        .map(([command]) => command)
        .find((command) => command instanceof LinkTaskSessionCommand);
      expect(link).toMatchObject({
        taskId: TASK,
        sessionId: 'session-1',
        seenStatus: 'todo',
        origin: 'agent',
        actor: { type: 'agent', agentId: 'bot-1' },
      });
      expect(result.content).toContain(`Linked to task ${TASK} "Fix login"`);
    });

    it('still answers the session it started when the link fails, saying so', async () => {
      const { queryBus, commandBus, call } = setup('full');
      const answer = queryBus.execute.getMockImplementation();
      queryBus.execute.mockImplementation(async (query: unknown) =>
        query instanceof FindTaskQuery ? task : answer?.(query),
      );
      commandBus.execute.mockImplementation(async (command: unknown) => {
        if (command instanceof LinkTaskSessionCommand) throw new Error('TASKS_009');
        return { sessionId: testId<SessionId>('session-1'), hints: [] as string[], seq: 0 };
      });
      const result = await call('sessions_start', {
        where: 'host',
        task: 'Fix the login',
        project_id: PROJECT,
        task_id: TASK,
      });
      expect(result.isError).toBeFalsy();
      expect(result.content).toContain('Started session session-1');
      expect(result.content).toContain(`It was not linked to task ${TASK}`);
    });

    it('refuses a task the owner cannot read before any card, starting nothing', async () => {
      const { queryBus, approvals, commandBus, call } = setup('auto');
      const answer = queryBus.execute.getMockImplementation();
      queryBus.execute.mockImplementation(async (query: unknown) => {
        if (query instanceof FindTaskQuery) throw new Error('TASKS_001');
        return answer?.(query);
      });
      const result = await call('sessions_start', {
        where: 'host',
        task: 'Fix the login',
        project_id: PROJECT,
        task_id: TASK,
      });
      expect(result.isError).toBe(true);
      expect(approvals.request).not.toHaveBeenCalled();
      expect(commandBus.execute).not.toHaveBeenCalled();
    });

    // What breaks this: a token granted sessions:write but not tasks:write
    // moving a task to In progress through the bot, which the task route
    // (`tasks:write`) would refuse it.
    it('refuses task_id before any card for a turn whose credential may not write tasks, starting nothing', async () => {
      const { queryBus, approvals, commandBus, call } = setup('auto', 'bot-1', {
        credentialScopes: ['sessions:write'],
      });
      const result = await call('sessions_start', {
        where: 'host',
        task: 'Fix the login',
        project_id: PROJECT,
        task_id: TASK,
      });
      expect(result.isError).toBe(true);
      expect(result.content).toContain('tasks:write');
      expect(result.content).toContain('without task_id');
      expect(approvals.request).not.toHaveBeenCalled();
      expect(commandBus.execute).not.toHaveBeenCalled();
      expect(queryBus.execute).not.toHaveBeenCalledWith(expect.any(FindTaskQuery));
    });

    it('starts nothing on a yes decided under scopes that may not write tasks, and links when they may', async () => {
      const started = setup('full');
      const answer = started.queryBus.execute.getMockImplementation();
      started.queryBus.execute.mockImplementation(async (query: unknown) =>
        query instanceof FindTaskQuery ? task : answer?.(query),
      );
      const approved = (credentialScopes: BotToolContext['credentialScopes']) =>
        started.definitions('sessions_start').runApproved(
          { where: 'host', task: 'Fix the login', project_id: PROJECT, task_id: TASK },
          {
            ...context('auto', started.approvals),
            credentialScopes,
            approvalId: 'approval-1',
            ...watch(approvedWriteFake()),
          },
          new AbortController().signal,
        );
      const refused = await approved(['sessions:write']);
      expect(refused.isError).toBe(true);
      expect(started.commandBus.execute).not.toHaveBeenCalled();
      const linked = await approved(['sessions:write', 'tasks:write']);
      expect(linked.content).toContain(`Linked to task ${TASK}`);
    });
  });

  // What breaks this: one sessions_start permission for both places, so an
  // Allow or a project grant given for cloud starts lets host starts run
  // unasked (or the reverse), as start_cloud_session and start_session never did.
  describe('sessions_start’s permission, kept apart per place', () => {
    const allowed = (setting: BotToolPermissionEntity) => permissionsOf([setting], []);
    const base = {
      organizationId: testId<OrganizationId>('org-1'),
      botId: testId<BotId>('bot-1'),
      userId: testId<UserId>('owner-1'),
    };

    it('runs a cloud start the owner allowed for the cloud, and still asks for a host start', async () => {
      const permissions = allowed(
        BotToolPermissionEntity.decide({
          ...base,
          tool: 'sessions_start:cloud',
          decision: 'allow',
        }),
      );
      const started = setup('auto', 'bot-1', { permissions });
      await started.call('sessions_start', { where: 'host', task: 'Fix it', project_id: PROJECT });
      expect(started.approvals.request).toHaveBeenCalledTimes(1);
      expect(started.commandBus.execute).not.toHaveBeenCalled();
      await started.call('sessions_start', {
        task: 'Fix it',
        project_id: PROJECT,
        wait_seconds: 0,
      });
      expect(started.approvals.request).toHaveBeenCalledTimes(1);
      expect(started.commandBus.execute).toHaveBeenCalledTimes(1);
    });

    it('lets a project grant given for host starts cover host starts there, never cloud starts', async () => {
      const permissions = allowed(
        BotToolPermissionEntity.grant({
          ...base,
          tool: 'sessions_start:host',
          subject: { kind: 'project', key: PROJECT, label: 'XRP Mobile' },
        }),
      );
      const started = setup('auto', 'bot-1', { permissions });
      await started.call('sessions_start', { where: 'host', task: 'Fix it', project_id: PROJECT });
      expect(started.commandBus.execute).toHaveBeenCalledTimes(1);
      expect(started.approvals.request).not.toHaveBeenCalled();
      await started.call('sessions_start', { task: 'Fix it', project_id: PROJECT });
      expect(started.approvals.request).toHaveBeenCalledTimes(1);
      expect(started.commandBus.execute).toHaveBeenCalledTimes(1);
    });

    it('refuses a start at a place the owner turned off, and still starts at the other', async () => {
      const permissions = allowed(
        BotToolPermissionEntity.decide({ ...base, tool: 'sessions_start:host', decision: 'off' }),
      );
      const started = setup('full', 'bot-1', { permissions });
      const off = await started.call('sessions_start', {
        where: 'host',
        task: 'Fix it',
        project_id: PROJECT,
      });
      expect(off.isError).toBe(true);
      expect(off.content).toContain('sessions_start:host is turned off');
      expect(started.commandBus.execute).not.toHaveBeenCalled();
      await started.call('sessions_start', {
        task: 'Fix it',
        project_id: PROJECT,
        wait_seconds: 0,
      });
      expect(started.commandBus.execute).toHaveBeenCalledTimes(1);
    });

    it('stores the place on the card, so its yes stands where the call runs', async () => {
      const { approvals, call } = setup('auto');
      await call('sessions_start', { task: 'Fix it', project_id: PROJECT });
      expect(approvals.request.mock.calls[0][0].input).toMatchObject({ where: 'cloud' });
    });
  });

  describe('sessions_start in the cloud', () => {
    const CLOUD_ID = 'session_014a8EH8DJs95X1iK8ZH9Y82';

    /** The session the create made, as the owner reads it back. */
    function readsBack(queryBus: ReturnType<typeof setup>['queryBus'], session: WorkSessionEntity) {
      queryBus.execute.mockImplementation(async (query: unknown) => {
        if (query instanceof FindHostQuery) return { host: { name: 'build-02' }, online: true };
        if (query instanceof FindSessionQuery) return session;
        return project;
      });
    }

    it('asks first under Auto, the card naming the cloud, the host, the repository and the task', async () => {
      const { commandBus, approvals, call } = setup('auto');
      await call('sessions_start', { task: 'Fix the test', project_id: PROJECT });
      expect(approvals.request.mock.calls[0][0]).toMatchObject({
        tool: 'sessions_start',
        summary: 'Start a Claude Code cloud session from build-02 in acme/xrp-mobile: Fix the test',
        subject: { kind: 'project', key: PROJECT, label: 'XRP Mobile' },
      });
      expect(commandBus.execute).not.toHaveBeenCalled();
    });

    it('creates the session the console’s Claude Code cloud does, which has the host run claude --cloud, and returns its claude.ai URL', async () => {
      const { commandBus, queryBus, call } = setup('full');
      readsBack(queryBus, cloudSession(CLOUD_ID));
      const result = await call('sessions_start', {
        task: 'Fix the failing test',
        project_id: PROJECT,
      });
      const command = commandBus.execute.mock.calls[0][0] as CreateSessionCommand;
      expect(command).toBeInstanceOf(CreateSessionCommand);
      expect(command).toMatchObject({ scope: owner, userId: 'owner-1', origin: 'bot' });
      expect(command.input).toMatchObject({
        hostId: HOME,
        agent: 'claude-code',
        cloud: true,
        projectId: PROJECT,
        prompt: 'Fix the failing test',
        checkouts: [{ installationId: INSTALLATION, githubRepoId: 42, baseBranch: 'main' }],
      });
      expect(command.idempotencyKey).toMatch(/^bot:turn-1:[0-9a-f]{32}$/);
      expect(result.content).toContain(`https://claude.ai/code/${CLOUD_ID}`);
      expect(result.data).toEqual({ sessionId: 'session-1' });
    });

    // What breaks this: a bot that started a cloud session that failed to
    // start, was never woken, and told the person only once they asked.
    it('follows the cloud session it started, unless told not to watch', async () => {
      const { queryBus, watches, call } = setup('full');
      readsBack(queryBus, cloudSession(CLOUD_ID));
      const followed = await call('sessions_start', { task: 'x', project_id: PROJECT });
      expect(watches.follow).toHaveBeenCalledWith(
        expect.anything(),
        'session-1',
        'first_task',
        undefined,
      );
      expect(followed.content).toContain('You are subscribed to it.');

      watches.follow.mockClear();
      await call('sessions_start', { task: 'x', project_id: PROJECT, watch: false });
      expect(watches.follow).toHaveBeenCalledWith(
        expect.anything(),
        'session-1',
        'first_task',
        false,
      );
    });

    it('answers without a URL when the host has not named the session within the wait', async () => {
      const { queryBus, call } = setup('full');
      readsBack(queryBus, cloudSession(null));
      const result = await call('sessions_start', {
        task: 'x',
        project_id: PROJECT,
        wait_seconds: 0,
      });
      expect(result.isError).toBeFalsy();
      expect(result.content).toContain('has not named it yet');
      expect(result.content).not.toContain('claude.ai/code/');
    });

    // What breaks this: the wait for the link cut short (an approved call's
    // minute) read back as a failure, so the bot starts the session again.
    it('says the session is created when its wait is cut short, never that it failed', async () => {
      const { queryBus, definitions, approvals } = setup('full');
      readsBack(queryBus, cloudSession(null));
      const stop = new AbortController();
      const running = definitions('sessions_start')
        .bind(context('full', approvals))
        .run({ task: 'x', project_id: PROJECT, wait_seconds: 30 }, { signal: stop.signal });
      await new Promise((resolve) => setTimeout(resolve, 20));
      stop.abort();
      const result = await running;
      expect(result.isError).toBeFalsy();
      expect(result.content).toContain('Created session session-1');
      expect(result.data).toEqual({ sessionId: 'session-1' });
    });

    it('does not wait on a host that is offline', async () => {
      const { commandBus, queryBus, call } = setup('full');
      commandBus.execute.mockResolvedValueOnce({
        sessionId: testId('session-2'),
        hints: ['host_offline'],
      });
      const result = await call('sessions_start', { task: 'x', project_id: PROJECT });
      expect(result.content).toContain('is offline');
      expect(queryBus.execute).not.toHaveBeenCalledWith(expect.any(FindSessionQuery));
    });

    it('refuses a repository the project does not hold, starting nothing', async () => {
      const { commandBus, call } = setup('full');
      const result = await call('sessions_start', {
        task: 'x',
        project_id: PROJECT,
        repository: 'acme/other',
      });
      expect(result.isError).toBe(true);
      expect(result.content).toContain('The project has no repository acme/other');
      expect(commandBus.execute).not.toHaveBeenCalled();
    });
    it('starts Codex’s cloud the same way, from the host, in the environment named, and returns its chatgpt.com URL', async () => {
      const { commandBus, queryBus, call } = setup('full');
      readsBack(queryBus, cloudSession('task_e_6823abc', 'codex'));
      const result = await call('sessions_start', {
        task: 'Fix the failing test',
        project_id: PROJECT,
        agent: 'codex',
        codex_environment: 'acme-mobile',
      });
      const command = commandBus.execute.mock.calls[0][0] as CreateSessionCommand;
      expect(command).toBeInstanceOf(CreateSessionCommand);
      expect(command.input).toMatchObject({
        hostId: HOME,
        agent: 'codex',
        cloud: true,
        codexEnvironment: 'acme-mobile',
      });
      expect(result.content).toContain('https://chatgpt.com/codex/tasks/task_e_6823abc');
    });

    it('refuses a Codex environment for Claude Code, starting nothing', async () => {
      const { commandBus, call } = setup('full');
      const result = await call('sessions_start', {
        task: 'x',
        project_id: PROJECT,
        codex_environment: 'acme-mobile',
      });
      expect(result.isError).toBe(true);
      expect(result.content).toContain(
        'codex_environment is only for codex; leave it out for claude-code.',
      );
      expect(commandBus.execute).not.toHaveBeenCalled();
    });

    it('asks first for Cursor, the card naming no host and the owner’s Cursor key it bills', async () => {
      const { commandBus, approvals, queryBus, call } = setup('auto');
      await call('sessions_start', {
        task: 'Fix the test',
        project_id: PROJECT,
        agent: 'cursor',
        model: 'grok-4.7',
      });
      expect(approvals.request.mock.calls[0][0]).toMatchObject({
        tool: 'sessions_start',
        summary:
          'Start a Cursor cloud session in acme/xrp-mobile, on your Cursor key, model grok-4.7: Fix the test',
      });
      expect(queryBus.execute).not.toHaveBeenCalledWith(expect.any(FindHostQuery));
      expect(commandBus.execute).not.toHaveBeenCalled();
    });

    // What breaks this: a bot writing into a cloud session the person
    // answers at its vendor (#1342: cloud sessions are watch-only).
    const CLOUD_SESSION = '9c1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f';
    it('refuses to prompt or answer a cloud session, before any card, with its link', async () => {
      for (const permission of ['auto', 'full'] as const) {
        const { commandBus, approvals, queryBus, call } = setup(permission);
        readsBack(queryBus, cursorSession());
        const sent = await call('send_to_session', { session_id: CLOUD_SESSION, text: 'Go on' });
        const answered = await call('answer_session', {
          session_id: CLOUD_SESSION,
          decision_id: 'd-1',
          option: 0,
        });
        for (const result of [sent, answered]) {
          expect(result.isError).toBe(true);
          expect(result.content).toContain('you can read and follow it, but not write to it');
          expect(result.content).toContain('https://cursor.com/agents?id=bc-session-1');
        }
        expect(approvals.request).not.toHaveBeenCalled();
        expect(commandBus.execute).not.toHaveBeenCalled();
      }
    });

    it('launches Cursor through the sessions’ own cloud command, with no host, and returns its Cursor URL', async () => {
      const { commandBus, queryBus, call } = setup('full');
      readsBack(queryBus, cursorSession());
      const result = await call('sessions_start', {
        task: 'Fix the failing test',
        project_id: PROJECT,
        agent: 'cursor',
        model: 'grok-4.7',
      });
      const command = commandBus.execute.mock.calls[0][0] as StartCloudSessionCommand;
      expect(command).toBeInstanceOf(StartCloudSessionCommand);
      expect(command).toMatchObject({ scope: owner, userId: 'owner-1', origin: 'bot' });
      expect(command.input).toEqual({
        provider: 'cursor',
        projectId: PROJECT,
        checkout: { installationId: INSTALLATION, githubRepoId: 42, baseBranch: 'main' },
        prompt: 'Fix the failing test',
        model: 'grok-4.7',
      });
      expect(command.idempotencyKey).toMatch(/^bot:turn-1:[0-9a-f]{32}$/);
      expect(result.content).toContain('https://cursor.com/agents?id=bc-session-1');
      expect(result.data).toEqual({ sessionId: 'session-1' });
    });

    it('refuses a field its cloud does not take before any card, so the owner is never asked to approve what cannot start', async () => {
      const { commandBus, approvals, call } = setup('auto');
      const result = await call('sessions_start', {
        task: 'x',
        project_id: PROJECT,
        agent: 'cursor',
        host_id: HOME,
      });
      expect(result.isError).toBe(true);
      expect(result.content).toContain('host_id is only for claude-code and codex');
      expect(approvals.request).not.toHaveBeenCalled();
      expect(commandBus.execute).not.toHaveBeenCalled();
    });

    it('refuses a repository the project does not hold before any card', async () => {
      const { approvals, call } = setup('auto');
      const result = await call('sessions_start', {
        task: 'x',
        project_id: PROJECT,
        agent: 'codex',
        repository: 'acme/other',
      });
      expect(result.isError).toBe(true);
      expect(result.content).toContain('The project has no repository acme/other');
      expect(approvals.request).not.toHaveBeenCalled();
    });

    it('refuses a host for Cursor, which runs with none, launching nothing', async () => {
      const { commandBus, call } = setup('full');
      const result = await call('sessions_start', {
        task: 'x',
        project_id: PROJECT,
        agent: 'cursor',
        host_id: HOME,
      });
      expect(result.isError).toBe(true);
      expect(result.content).toContain(
        'host_id is only for claude-code and codex; leave it out for cursor.',
      );
      expect(commandBus.execute).not.toHaveBeenCalled();
    });

    it('refuses a model Claude Code does not have, naming the ones it has, starting nothing', async () => {
      const { commandBus, call } = setup('full');
      const result = await call('sessions_start', {
        task: 'x',
        project_id: PROJECT,
        model: 'grok-4.7',
      });
      expect(result.isError).toBe(true);
      expect(result.content).toContain('Claude Code has no model "grok-4.7"');
      expect(commandBus.execute).not.toHaveBeenCalled();
    });

    // What breaks this: a model, effort, permission mode or base branch the
    // person asked for dropped on the way, so the cloud session runs at the
    // defaults whatever they said.
    it('starts a Claude Code cloud session with the model, effort, permission and branch it was given, and says so on the card', async () => {
      const asked = setup('auto');
      const input = {
        task: 'Fix the test',
        project_id: PROJECT,
        model: 'opus',
        effort: 'high',
        permission: 'auto',
        base_branch: 'develop',
      };
      await asked.call('sessions_start', input);
      expect(asked.approvals.request.mock.calls[0][0].summary).toBe(
        'Start a Claude Code cloud session from build-02 in acme/xrp-mobile (Opus 5.6, high effort, auto), branch develop: Fix the test',
      );

      const { commandBus, queryBus, call } = setup('full');
      readsBack(queryBus, cloudSession(CLOUD_ID));
      await call('sessions_start', input);
      expect((commandBus.execute.mock.calls[0][0] as CreateSessionCommand).input).toMatchObject({
        cloud: true,
        launch: { model: 'claude-opus-5-6', effort: 'high', permission: 'auto' },
        checkouts: [{ installationId: INSTALLATION, githubRepoId: 42, baseBranch: 'develop' }],
      });
    });

    // What breaks this: a cloud start that names no mode sent at `auto` (or
    // `ask`) behind the person's back, where it always ran at the cloud's own default.
    it('sends no launch when none was chosen, so the cloud keeps its own defaults', async () => {
      const { commandBus, queryBus, call } = setup('full');
      readsBack(queryBus, cloudSession(CLOUD_ID));
      await call('sessions_start', { task: 'x', project_id: PROJECT });
      const body = (commandBus.execute.mock.calls[0][0] as CreateSessionCommand).input;
      expect(body.launch).toBeUndefined();
    });

    // What breaks this: a card the owner approves for a start Claude Code then
    // refuses ("a cloud session cannot bypass permissions").
    it('refuses full access for a cloud session before any card, starting nothing', async () => {
      const { commandBus, approvals, call } = setup('auto');
      const result = await call('sessions_start', {
        where: 'cloud',
        task: 'x',
        project_id: PROJECT,
        permission: 'full',
      });
      expect(result.isError).toBe(true);
      expect(approvals.request).not.toHaveBeenCalled();
      expect(commandBus.execute).not.toHaveBeenCalled();
    });

    it('refuses a permission mode for Codex cloud, which takes none, before any card', async () => {
      const { commandBus, approvals, call } = setup('auto');
      const result = await call('sessions_start', {
        task: 'x',
        project_id: PROJECT,
        agent: 'codex',
        permission: 'auto',
      });
      expect(result.isError).toBe(true);
      expect(result.content).toContain(
        'permission is only for claude-code; leave it out for codex.',
      );
      expect(approvals.request).not.toHaveBeenCalled();
      expect(commandBus.execute).not.toHaveBeenCalled();
    });
  });

  describe('sessions_start, several cloud sessions on one card', () => {
    const batch = (count: number) =>
      Array.from({ length: count }, (_, index) => ({
        task: `Review module ${index + 2}`,
        project_id: PROJECT,
        name: `Payments-0${index + 2}`,
      }));

    /** Each create answers its own session, which reads back with its own claude.ai id. */
    function startsEach(setupResult: ReturnType<typeof setup>, failing?: number) {
      let made = 0;
      const running = { now: 0, most: 0 };
      setupResult.commandBus.execute.mockImplementation(async () => {
        const number = ++made;
        running.now += 1;
        running.most = Math.max(running.most, running.now);
        await new Promise((resolve) => setTimeout(resolve, 5));
        running.now -= 1;
        if (number === failing) throw new Error('Host build-02 refused the checkout');
        return { sessionId: testId<SessionId>(`session-${number}`), hints: [] as string[], seq: 0 };
      });
      setupResult.queryBus.execute.mockImplementation(async (query: unknown) => {
        if (query instanceof FindHostQuery) return { host: { name: 'build-02' }, online: true };
        if (query instanceof FindSessionQuery) {
          return cloudSession(`session_cloud_${query.sessionId}`);
        }
        return project;
      });
      return running;
    }

    // What breaks this: a batch that raises one card per session again, so
    // the person approves seven cards to start seven sessions.
    it('asks once under Auto, one card naming every session, and starts nothing', async () => {
      const { queryBus, commandBus, approvals, call } = setup('auto');
      await call('sessions_start', { sessions: batch(3) });
      // The host they share is asked its name once.
      expect(
        queryBus.execute.mock.calls.filter(([query]) => query instanceof FindHostQuery),
      ).toHaveLength(1);
      expect(approvals.request).toHaveBeenCalledTimes(1);
      expect(approvals.request.mock.calls[0][0]).toMatchObject({
        tool: 'sessions_start',
        input: expect.objectContaining({ where: 'cloud' }),
        summary:
          'Start 3 Claude Code cloud sessions from build-02 in acme/xrp-mobile: 1. Payments-02; 2. Payments-03; 3. Payments-04',
        subject: { kind: 'project', key: PROJECT, label: 'XRP Mobile' },
      });
      expect(commandBus.execute).not.toHaveBeenCalled();
    });

    // What breaks this: the batch taking fewer launch fields than the single
    // start, so a batch at auto has to be started one call at a time.
    it('starts each entry with its own launch', async () => {
      const sessions = [
        { ...batch(1)[0], permission: 'auto', model: 'sonnet', base_branch: 'develop' },
        { ...batch(2)[1], effort: 'max' },
      ];
      const started = setup('full');
      startsEach(started);
      await started.call('sessions_start', { sessions });
      const bodies = started.commandBus.execute.mock.calls.map(
        ([command]) => (command as CreateSessionCommand).input,
      );
      expect(bodies).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            launch: { model: 'claude-sonnet-5-6', permission: 'auto' },
            checkouts: [expect.objectContaining({ baseBranch: 'develop' })],
          }),
          expect.objectContaining({ launch: { effort: 'max' } }),
        ]),
      );
    });

    // What breaks this: the batch waiting on each start before the next, so
    // seven starts take seven waits rather than one.
    it('starts every session side by side and answers one line each, in order, with its link', async () => {
      const started = setup('full');
      const running = startsEach(started);
      const result = await started.call('sessions_start', { sessions: batch(3) });
      expect(running.most).toBe(3);
      const lines = result.content.split('\n');
      expect(lines[0]).toContain('3 cloud session starts ran side by side');
      expect(lines.slice(1)).toEqual([
        expect.stringMatching(
          /^1\. Payments-02: https:\/\/claude\.ai\/code\/session_cloud_session-\d \(session session-\d\)$/,
        ),
        expect.stringMatching(/^2\. Payments-03: https:\/\/claude\.ai\/code\//),
        expect.stringMatching(/^3\. Payments-04: https:\/\/claude\.ai\/code\//),
        // Every watch said the same: once, after the lines.
        'You are subscribed to it.',
      ]);
      expect(started.watches.follow).toHaveBeenCalledTimes(3);
    });

    it('names on the card the host each entry starts from', async () => {
      const { queryBus, approvals, call } = setup('auto');
      const answer = queryBus.execute.getMockImplementation();
      queryBus.execute.mockImplementation(async (query: unknown) =>
        query instanceof FindHostQuery
          ? { host: { name: query.hostId === HOME ? 'build-02' : 'studio' }, online: true }
          : answer?.(query),
      );
      const [first, second] = batch(2);
      const sessions = [first, { ...second, host_id: '88888888-8888-4888-8888-888888888888' }];
      await call('sessions_start', { sessions });
      const { summary } = approvals.request.mock.calls[0][0];
      expect(summary).toBe(
        'Start 2 cloud sessions: Claude Code from build-02 in acme/xrp-mobile (1); Claude Code from studio in acme/xrp-mobile (2): 1. Payments-02; 2. Payments-03',
      );
    });

    it('asks no host its name for the entries that run on none', async () => {
      const { queryBus, approvals, call } = setup('auto');
      await call('sessions_start', {
        sessions: batch(2).map((entry) => ({ ...entry, agent: 'cursor' })),
      });
      expect(approvals.request).toHaveBeenCalledTimes(1);
      expect(queryBus.execute).not.toHaveBeenCalledWith(expect.any(FindHostQuery));
    });

    it('refuses the whole call before any card when one entry cannot start, naming it', async () => {
      const { commandBus, approvals, call } = setup('auto');
      const sessions = batch(3);
      sessions[1] = { ...sessions[1], repository: 'acme/other' } as (typeof sessions)[number];
      const result = await call('sessions_start', { sessions });
      expect(result.isError).toBe(true);
      expect(result.content).toContain('Entry 2 (Payments-03) cannot start');
      expect(approvals.request).not.toHaveBeenCalled();
      expect(commandBus.execute).not.toHaveBeenCalled();
    });

    it('keeps going when one start fails, that line saying why', async () => {
      const started = setup('full');
      startsEach(started, 2);
      const result = await started.call('sessions_start', { sessions: batch(3) });
      expect(result.isError).toBeFalsy();
      expect(result.content).toContain('2. Payments-03: did not start:');
      // An error outside our catalog is never passed through as its own text.
      expect(result.content).not.toContain('Host build-02 refused');
      expect(result.content).toMatch(/1\. Payments-02: .*claude\.ai/);
      expect(result.content).toMatch(/3\. Payments-04: .*claude\.ai/);
    });

    // What breaks this: every entry of an approved batch keyed by the one
    // approval, so the second start is read as a retry of the first and
    // only one session starts.
    it('keys each entry of an approved batch on its own, so identical entries start two sessions', async () => {
      const started = setup('full');
      startsEach(started);
      const definition = started.definitions('sessions_start');
      const same = { task: 'Same brief', project_id: PROJECT };
      await definition.runApproved(
        { sessions: [same, same], wait_seconds: 0 },
        {
          ...context('auto', started.approvals),
          approvalId: 'approval-9',
          ...watch(approvedWriteFake()),
        },
        new AbortController().signal,
      );
      const keys = started.commandBus.execute.mock.calls.map(
        (each) => (each[0] as CreateSessionCommand).idempotencyKey,
      );
      expect(keys).toEqual(['bot:approval:approval-9:0', 'bot:approval:approval-9:1']);
    });

    // What breaks this: a session created, then reported as not started
    // because the call stopped while it waited for its link, so the bot
    // starts it again.
    it('says a session it created is created when the call stops before its link is read', async () => {
      const started = setup('full');
      startsEach(started);
      started.queryBus.execute.mockImplementation(async (query: unknown) => {
        if (query instanceof FindHostQuery) return { host: { name: 'build-02' }, online: true };
        if (query instanceof FindSessionQuery) return cloudSession(null);
        return project;
      });
      const stop = new AbortController();
      const definition = started.definitions('sessions_start');
      const running = definition
        .bind(context('full', started.approvals))
        .run({ sessions: batch(2), wait_seconds: 30 }, { signal: stop.signal });
      await new Promise((resolve) => setTimeout(resolve, 50));
      stop.abort();
      const result = await running;
      expect(started.commandBus.execute).toHaveBeenCalledTimes(2);
      expect(result.content).toMatch(/1\. Payments-02: still starting, .*\(session session-\d\)/);
      expect(result.content).toContain('it exists, do not start it again');
      expect(result.content).not.toContain(': did not start');
    });

    it('starts nothing once the call is stopped before it begins', async () => {
      const started = setup('full');
      startsEach(started);
      const stop = new AbortController();
      stop.abort();
      const result = await started
        .definitions('sessions_start')
        .bind(context('full', started.approvals))
        .run({ sessions: batch(2) }, { signal: stop.signal });
      expect(started.commandBus.execute).not.toHaveBeenCalled();
      expect(result.content).toContain('1. Payments-02: not started: the call was stopped');
    });

    it('tells a failed start by its catalog code and detail, not a bare title', async () => {
      const started = setup('full');
      startsEach(started);
      started.commandBus.execute.mockRejectedValueOnce(
        new AppError(
          { code: 'CLOUD_AGENTS_004', message: 'No cloud agent key', httpStatus: 409 },
          { detail: 'Add a Cursor key in Settings → Cloud agents.' },
        ),
      );
      const result = await started.call('sessions_start', { sessions: batch(2) });
      expect(result.content).toMatch(
        /\d\. Payments-0\d: did not start: CLOUD_AGENTS_004: No cloud agent key\. Add a Cursor key/,
      );
    });

    // What breaks this: a batch's answer longer than an approved call's stored
    // result (BOT_APPROVAL_RESULT_MAX), so the later sessions never reach the bot.
    it('answers ten long-named sessions within what an approved call stores', async () => {
      const started = setup('full');
      startsEach(started);
      const sessions = Array.from({ length: 10 }, (_, index) => ({
        task: 'x',
        project_id: PROJECT,
        name: `${'A very long session name '.repeat(3)}${index}`,
      }));
      const result = await started.call('sessions_start', { sessions });
      expect(Array.from(result.content).length).toBeLessThanOrEqual(BOT_APPROVAL_RESULT_MAX);
      const lines = result.content.split('\n');
      for (let number = 1; number <= 10; number++) {
        expect(
          lines.some((line) => line.startsWith(`${number}. `) && line.includes('claude.ai/code/')),
        ).toBe(true);
      }
      expect(result.content.match(/You are subscribed to it\./g)).toHaveLength(1);
    });

    it('takes at most the batch cap, so the card stays readable', async () => {
      const { commandBus, call } = setup('full');
      const result = await call('sessions_start', { sessions: batch(11) });
      expect(result.isError).toBe(true);
      expect(commandBus.execute).not.toHaveBeenCalled();
    });

    it('refuses a batch on a host, or a field of one session beside it, before any card', async () => {
      const { commandBus, approvals, call } = setup('auto');
      const onHost = await call('sessions_start', { where: 'host', sessions: batch(2) });
      expect(onHost.isError).toBe(true);
      expect(onHost.content).toContain('cloud sessions only');
      const beside = await call('sessions_start', { sessions: batch(2), task_id: PROJECT });
      expect(beside.isError).toBe(true);
      expect(beside.content).toContain('task_id cannot sit beside sessions');
      const tooLong = await call('sessions_start', { sessions: batch(2), wait_seconds: 90 });
      expect(tooLong.isError).toBe(true);
      expect(approvals.request).not.toHaveBeenCalled();
      expect(commandBus.execute).not.toHaveBeenCalled();
    });

    it('refuses a call with neither a task nor sessions before any card', async () => {
      const { approvals, call } = setup('auto');
      const result = await call('sessions_start', { project_id: PROJECT });
      expect(result.isError).toBe(true);
      expect(approvals.request).not.toHaveBeenCalled();
    });
  });

  it('stops a session through the sessions’ own command, in the owner’s scope', async () => {
    const { commandBus, call } = setup('full');
    await call('stop_session', { session_id: HOME });
    expect(commandBus.execute).toHaveBeenCalledWith(expect.any(StopSessionCommand));
    expect(commandBus.execute.mock.calls[0][0]).toMatchObject({ scope: owner, sessionId: HOME });
  });

  // The API does send an owed stop again, so the person's chat marks no
  // failure; the bot's words still say otherwise.
  it('does not promise a stop to an offline host, and tells the bot to check and stop again', async () => {
    const { commandBus, call, session } = setup('full');
    commandBus.execute.mockResolvedValueOnce({ sessionId: session.id, hints: ['host_offline'] });
    const result = await call('stop_session', { session_id: session.id });
    expect(result.content).toContain('the stop did not reach it and is not sent again');
    expect(result.content).not.toContain('when it comes back');
    expect(stepOutcomeOfData(result.data?.[STEP_OUTCOME_DATA_KEY])).toBeNull();
  });

  // What breaks this: a restart that never reached its host drawn as done.
  it('marks a restart its offline host never heard as failed for the chat', async () => {
    const { commandBus, call, session } = setup('full');
    session.recordEvents([
      { seq: 5, kind: SESSION_EVENT_KINDS.STARTED, payload: {}, occurredAt: new Date() },
      { seq: 6, kind: SESSION_EVENT_KINDS.STOPPED, payload: {}, occurredAt: new Date() },
    ]);
    commandBus.execute.mockResolvedValueOnce({ sessionId: session.id, hints: ['host_offline'] });
    const { data } = await call('restart_session', { session_id: session.id });
    expect(codedReason(data)).toBe('The session’s host is offline');
  });

  // What breaks this: a launch the API still sends marked as lost.
  it('marks no failure on a restart of a session its offline host never started', async () => {
    const { commandBus, queryBus, call } = setup('full');
    const session = WorkSessionEntity.request({
      organizationId: testId('org-1'),
      projectId: PROJECT,
      createdByUserId: testId('owner-1'),
      hostId: HOME,
      slug: 'swift-wren-7gyezw',
      agent: 'claude-code',
    });
    queryBus.execute.mockImplementation(async (query: unknown) => {
      if (query instanceof FindHostQuery) return { host: { name: 'build-02' }, online: false };
      return query instanceof FindSessionQuery ? session : null;
    });
    session.recordEvents([
      {
        seq: 1,
        kind: SESSION_EVENT_KINDS.STOPPED,
        payload: {},
        occurredAt: new Date(),
      },
    ]);
    commandBus.execute.mockResolvedValueOnce({ sessionId: session.id, hints: ['host_offline'] });
    const { data } = await call('restart_session', { session_id: session.id });
    expect(stepOutcomeOfData(data?.[STEP_OUTCOME_DATA_KEY])).toBeNull();
  });

  // What breaks this: a session stopped idle could be brought back only by the
  // person opening it in the console, so a bot that followed it stalled there.
  it('restarts a stopped session through the sessions’ own command, and says to prompt once it is back', async () => {
    const { commandBus, call, session } = setup('full');
    session.recordEvents([
      {
        seq: 5,
        kind: SESSION_EVENT_KINDS.STOPPED,
        payload: {},
        occurredAt: new Date(),
      },
    ]);
    const result = await call('restart_session', { session_id: session.id });
    expect(commandBus.execute).toHaveBeenCalledWith(expect.any(RestartSessionCommand));
    expect(commandBus.execute.mock.calls[0][0]).toMatchObject({
      scope: owner,
      sessionId: session.id,
    });
    expect(result.isError).toBeFalsy();
    expect(result.content).toContain('send your prompt then, not before');
  });

  it('turns a prompt to a stopped session away with the way back, before any card', async () => {
    const { commandBus, approvals, call, session } = setup('auto');
    session.recordEvents([
      {
        seq: 5,
        kind: SESSION_EVENT_KINDS.STOPPED,
        payload: {},
        occurredAt: new Date(),
      },
    ]);
    const result = await call('send_to_session', { session_id: session.id, text: 'Go on' });
    expect(result.isError).toBe(true);
    expect(result.content).toContain('Call restart_session to bring it back');
    expect(approvals.request).not.toHaveBeenCalled();
    expect(commandBus.execute).not.toHaveBeenCalled();
  });

  // What breaks this: a restart drops a close still owed to the host, so a bot
  // restarting a session the person closed while its host was away undid the close.
  it('refuses to restart a stopped session whose close is still owed, before any card', async () => {
    const { commandBus, approvals, call, session } = setup('auto');
    session.recordEvents([
      { seq: 5, kind: SESSION_EVENT_KINDS.STOPPED, payload: {}, occurredAt: new Date() },
      { seq: 6, kind: SESSION_EVENT_KINDS.CLOSE_REQUESTED, payload: {}, occurredAt: new Date() },
    ]);
    const result = await call('restart_session', { session_id: session.id });
    expect(result.isError).toBe(true);
    expect(result.content).toContain('a restart would cancel it');
    expect(approvals.request).not.toHaveBeenCalled();
    expect(commandBus.execute).not.toHaveBeenCalled();
  });

  // What breaks this: a restart of a running session ends its agent mid-task.
  it('refuses to restart a session that is not stopped, before any card', async () => {
    const { commandBus, approvals, call, session } = setup('auto');
    const result = await call('restart_session', { session_id: session.id });
    expect(result.isError).toBe(true);
    expect(result.content).toContain('is not stopped, so there is nothing to restart');
    expect(approvals.request).not.toHaveBeenCalled();
    expect(commandBus.execute).not.toHaveBeenCalled();
  });

  it('asks before prompting a session, the card naming the session and the words', async () => {
    const { commandBus, approvals, call, session } = setup('auto');
    const result = await call('send_to_session', {
      session_id: session.id,
      text: 'Now run the tests',
    });
    // Only on a card: nothing reached the session, so the chat names none.
    expect(result.data?.sessionId).toBeUndefined();
    expect(approvals.request.mock.calls[0][0]).toMatchObject({
      tool: 'send_to_session',
      summary: 'Tell the session "Fix login": Now run the tests',
    });
    expect(commandBus.execute).not.toHaveBeenCalled();
  });

  it('sends a prompt as the bot whose turn made the call, and follows the task it starts', async () => {
    const { commandBus, watches, call, session } = setup('full');
    const result = await call('send_to_session', { session_id: session.id, text: 'Run the tests' });
    const command = commandBus.execute.mock.calls[0][0] as SendSessionPromptCommand;
    expect(command).toBeInstanceOf(SendSessionPromptCommand);
    expect(command).toMatchObject({
      scope: owner,
      sessionId: session.id,
      text: 'Run the tests',
      sender: { kind: 'bot', botId: 'bot-1', turnId: 'turn-1' },
    });
    // The session had no task yet, so the prompt opens task 1, and that is the one watched.
    expect(watches.follow).toHaveBeenCalledWith(
      expect.anything(),
      session.id,
      { turn: 1 },
      undefined,
    );
    expect(result.content).toContain('You follow its task.');
    // What breaks this: words about a session with no line in the chat saying which.
    expect(result.data?.sessionId).toBe(session.id);
    // Where the log stood once the prompt was in, so the next read starts after it.
    expect(result.content).toContain('sessions_read with after_seq 7 reads only what followed');
  });

  it('names the option it picks on the card, read against what the session waits on', async () => {
    const { approvals, call, session } = setup('auto');
    await call('answer_session', { session_id: session.id, decision_id: 'perm-1', option: 1 });
    expect(approvals.request.mock.calls[0][0].summary).toBe(
      'Answer "Fix login"\'s dialog "Do you want to proceed?": No',
    );
  });

  it('refuses an answer to a decision the session no longer waits on, before any card', async () => {
    const { approvals, commandBus, call, session } = setup('auto');
    const result = await call('answer_session', {
      session_id: session.id,
      decision_id: 'perm-0',
      option: 0,
    });
    expect(result.isError).toBe(true);
    expect(result.content).toContain('now waits on decision perm-1');
    expect(approvals.request).not.toHaveBeenCalled();
    expect(commandBus.execute).not.toHaveBeenCalled();
  });

  it('answers through the sessions’ own command, in the owner’s scope', async () => {
    const { commandBus, call, session } = setup('full');
    const result = await call('answer_session', {
      session_id: session.id,
      decision_id: 'perm-1',
      option: 0,
    });
    expect(result.data?.sessionId).toBe(session.id);
    const command = commandBus.execute.mock.calls[0][0] as AnswerSessionDecisionCommand;
    expect(command).toBeInstanceOf(AnswerSessionDecisionCommand);
    expect(command).toMatchObject({
      scope: owner,
      sessionId: session.id,
      answer: { id: 'perm-1', option: 0 },
    });
  });
  // What breaks this: an agent that finishes between the answer and the
  // watch, so a watch taken from "now" counts its end as known and the bot
  // is never told how the task it unblocked went.
  it('follows the task it unblocked by the number read before answering, unless told not to watch', async () => {
    const { watches, call, session } = setup('full');
    session.reseatLatestTurn({
      ...(session.latestTurn ?? {}),
      seq: 3,
      state: 'requires_action',
    } as SessionTurnFold);
    const result = await call('answer_session', {
      session_id: session.id,
      decision_id: 'perm-1',
      option: 0,
    });
    expect(watches.follow).toHaveBeenCalledWith(
      expect.anything(),
      session.id,
      { answered: 3 },
      undefined,
    );
    expect(result.content).toContain('You follow its task.');

    watches.follow.mockClear();
    await call('answer_session', {
      session_id: session.id,
      decision_id: 'perm-1',
      option: 0,
      watch: false,
    });
    expect(watches.follow).toHaveBeenCalledWith(
      expect.anything(),
      session.id,
      { answered: 3 },
      false,
    );
  });

  // Who decides is the bot's preset (Jordi, 2026-11-10): under Approve for
  // me the person, on a card of its own past every grant; under Full access
  // the bot. What breaks this: a grant given for answering tests letting a
  // recursive delete through unseen, or a card stopping a Full access bot.
  it('under Auto, puts letting a destructive dialog through on a card offering only this call', async () => {
    const { queryBus, commandBus, approvals, call } = setup('auto');
    const destructive = destructiveSession();
    queryBus.execute.mockResolvedValue(destructive);
    await call('answer_session', { session_id: destructive.id, decision_id: 'perm-2', option: 0 });
    expect(approvals.request).toHaveBeenCalledWith(
      expect.objectContaining({ tool: 'answer_session', perCallOnly: true }),
    );
    expect(commandBus.execute).not.toHaveBeenCalled();
  });

  it('under Full access, lets a destructive dialog through on its own', async () => {
    const { queryBus, commandBus, approvals, call } = setup('full');
    const destructive = destructiveSession();
    queryBus.execute.mockResolvedValue(destructive);
    await call('answer_session', { session_id: destructive.id, decision_id: 'perm-2', option: 0 });
    expect(approvals.request).not.toHaveBeenCalled();
    expect(commandBus.execute.mock.calls[0][0]).toMatchObject({
      answer: { id: 'perm-2', option: 0 },
    });
  });

  it('turns a destructive dialog down on its own under Full access', async () => {
    const { queryBus, commandBus, approvals, call } = setup('full');
    const destructive = destructiveSession();
    queryBus.execute.mockResolvedValue(destructive);
    await call('answer_session', { session_id: destructive.id, decision_id: 'perm-2', option: 2 });
    expect(approvals.request).not.toHaveBeenCalled();
    expect(commandBus.execute.mock.calls[0][0]).toMatchObject({
      answer: { id: 'perm-2', option: 2 },
    });
  });

  // What breaks this: under Auto, a lookup that fails here and
  // succeeds in the command lets a destructive approval through on a grant.
  it('under Auto, puts an answer whose decision it cannot read on a card of its own', async () => {
    const { queryBus, commandBus, approvals, call, session } = setup('auto');
    queryBus.execute.mockRejectedValueOnce(new Error('connection reset'));
    await call('answer_session', { session_id: session.id, decision_id: 'perm-1', option: 0 });
    expect(commandBus.execute).not.toHaveBeenCalled();
    expect(approvals.request).toHaveBeenCalledWith(
      expect.objectContaining({ tool: 'answer_session', perCallOnly: true }),
    );
  });

  describe('close_session', () => {
    it('asks first, the card naming the session and that its worktree goes, nothing closed', async () => {
      const { queryBus, commandBus, approvals, call } = setup('auto');
      const failed = failedBotSession();
      queryBus.execute.mockResolvedValue(failed);
      await call('close_session', { session_id: failed.id });
      expect(approvals.request.mock.calls[0][0]).toMatchObject({
        tool: 'close_session',
        summary: `Close the session "Bump deps" (${failed.id}) and remove its worktree`,
        subject: { kind: 'session', key: failed.id, label: 'Bump deps' },
      });
      expect(commandBus.execute).not.toHaveBeenCalled();
    });

    it('closes a failed session a bot started through the sessions’ own close, keeping unpushed work', async () => {
      const { queryBus, commandBus, call } = setup('full');
      const failed = failedBotSession();
      queryBus.execute.mockResolvedValue(failed);
      const result = await call('close_session', { session_id: failed.id });
      const command = commandBus.execute.mock.calls[0][0] as CloseSessionCommand;
      expect(command).toBeInstanceOf(CloseSessionCommand);
      expect(command).toMatchObject({
        scope: owner,
        sessionId: failed.id,
        acceptUnpushedWork: false,
      });
      expect(result.isError).toBeFalsy();
      expect(result.content).toContain(`Asked session ${failed.id} to close.`);
    });

    // What breaks this: a close that is over already (a cloud session's, or one whose
    // host was removed) answered "closes once its host hears it".
    it('says a session is closed when nothing waits on a host', async () => {
      const { queryBus, commandBus, call } = setup('full');
      const cloud = cloudSession(null, 'claude-code', 'bot');
      queryBus.execute.mockResolvedValue(cloud);
      commandBus.execute.mockResolvedValue({ sessionId: cloud.id, hints: [], settled: true });
      const result = await call('close_session', { session_id: cloud.id });
      expect(result.content).toBe(`Session ${cloud.id} is closed.`);
    });

    // What breaks this: a bot woken by a finished session it only followed
    // closed it, though another bot had started it and meant to come back.
    it('refuses a session another bot started, under either permission, closing nothing', async () => {
      for (const permission of ['auto', 'full'] as const) {
        const { queryBus, commandBus, approvals, call } = setup(permission);
        const theirs = failedBotSession(testId('bot-2'));
        queryBus.execute.mockResolvedValue(theirs);
        const result = await call('close_session', { session_id: theirs.id });
        expect(result.isError).toBe(true);
        expect(result.content).toContain('was started by another bot');
        expect(approvals.request).not.toHaveBeenCalled();
        expect(commandBus.execute).not.toHaveBeenCalled();
      }
    });

    it('refuses a session the person started, under either permission, closing nothing', async () => {
      for (const permission of ['auto', 'full'] as const) {
        const { commandBus, approvals, call, session } = setup(permission);
        const result = await call('close_session', { session_id: session.id });
        expect(result.isError).toBe(true);
        expect(result.content).toContain('was not started by a bot (it is a person session)');
        expect(approvals.request).not.toHaveBeenCalled();
        expect(commandBus.execute).not.toHaveBeenCalled();
      }
    });
  });
});
