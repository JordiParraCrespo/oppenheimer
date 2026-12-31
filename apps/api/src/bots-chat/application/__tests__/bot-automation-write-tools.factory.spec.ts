import { emptyScope } from '@oppenheimer/backend-authz';
import { testId } from '../../../__tests__/ids.spec-support';
import { commandBusFake, queryBusFake } from '../../../__tests__/nest-fakes.spec-support';
import { CreateAutomationCommand } from '../../../automations/commands/create-automation/create-automation.command';
import { RunAutomationCommand } from '../../../automations/commands/run-automation/run-automation.command';
import { FindAutomationQuery } from '../../../automations/queries/find-automation/find-automation.query';
import { botMailAccountsResolverFake } from '../../__tests__/bots-chat-collaborators.spec-support';
import { CALL_CLOCK } from '../../__tests__/call-clock.spec-support';
import { NO_PERMISSIONS } from '../../domain/approvals/bot-tool-permission.policy';
import { causeOf } from '../../domain/messages/bot-step-cause.policy';
import { BotTurnBudget } from '../../domain/turns/bot-turn-budget.policy';
import type { BotApprovalRequesterPort } from '../approvals/bot-approval-requester.port';
import { BotAutomationWriteToolsFactory } from '../follow-ups/bot-automation-write-tools.factory';
import type { BotToolContext } from '../tools/bot-tool.factory';

/**
 * The automation writes a bot makes (#1352): `automations_create` saves one
 * through the automations module's own create command, checked by the shared
 * schema first, and `automations_run` starts one run through run-automation.
 * Both ask under Ask and Auto; an automation at full permission is a card of
 * its own there. What the commands do is the automations module's specs.
 */
const owner = emptyScope(testId('owner-1'), testId('org-1'));
const AUTOMATION = '11111111-1111-4111-8111-111111111111';
const PROJECT = '22222222-2222-4222-8222-222222222222';
const HOST = '44444444-4444-4444-8444-444444444444';
const INSTALLATION = '55555555-5555-4555-8555-555555555555';

const CREATE = {
  name: 'Weekly lockfile audit',
  prompt: 'Audit the lockfile for vulnerable packages and open a pull request fixing them.',
  project_id: PROJECT,
  agent: 'claude-code',
  host_id: HOST,
  repositories: [{ installation_id: INSTALLATION, github_repo_id: 718293645 }],
  triggers: [{ source: 'schedule', frequency: 'weekly', days: [0], hour: 22, minute: 0 }],
};

function setup(permission: BotToolContext['permission'], target = 'session', runsAt = 'auto') {
  const request = vi.fn<BotApprovalRequesterPort['request']>(async () => ({
    status: 'requested',
    approvalId: 'approval-1',
  }));
  const context: BotToolContext = {
    owner,
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    conversationId: 'bot-1',
    turnId: 'turn-1',
    homeHostId: null,
    timeZone: 'Europe/Madrid',
    permission,
    permissions: NO_PERMISSIONS,
    budget: new BotTurnBudget(),
    clock: CALL_CLOCK,
    credentialScopes: null,
    approvals: { request },
  };
  const commandBus = {
    execute: vi.fn(async (command: unknown) =>
      command instanceof RunAutomationCommand ? 'run-1' : AUTOMATION,
    ),
  };
  const queryBus = {
    execute: vi.fn(async (query: unknown) => {
      if (!(query instanceof FindAutomationQuery)) throw new Error('unexpected query');
      return {
        automation: {
          id: AUTOMATION,
          name: 'Weekly lockfile audit',
          isPaused: false,
          pausedReason: null,
          triggers: [],
          target: { kind: target, revision: { permission: runsAt } },
        },
        digest: null,
      };
    }),
  };
  const factory = new BotAutomationWriteToolsFactory(
    commandBusFake(commandBus.execute),
    queryBusFake(queryBus.execute),
    botMailAccountsResolverFake(),
  );
  const call = (name: string, input: unknown) => {
    const found = factory.definitions().find((definition) => definition.name === name);
    if (!found) throw new Error(`no tool ${name}`);
    return found.bind(context).run(input, { signal: new AbortController().signal });
  };
  return { call, request, commandBus, queryBus, factory, context };
}

describe('automations_create', () => {
  // What breaks this: an automation, which runs an agent as the owner, saved
  // without the person's yes under Ask or Auto.
  it('asks first under Auto, the card saying what it saves and where it runs', async () => {
    const { call, request, commandBus } = setup('auto');
    await call('automations_create', CREATE);
    expect(request.mock.calls[0]?.[0]).toMatchObject({ tool: 'automations_create' });
    expect(request.mock.calls[0]?.[0].summary).toContain(
      `Save automation "Weekly lockfile audit": claude-code runs on: host ${HOST}`,
    );
    expect(commandBus.execute).not.toHaveBeenCalled();
  });

  it('saves through the create command under Full access, as the console would send it', async () => {
    const { call, request, commandBus } = setup('full');
    const result = await call('automations_create', CREATE);
    expect(request).not.toHaveBeenCalled();
    const [command] = commandBus.execute.mock.calls[0] as [CreateAutomationCommand];
    expect(command).toBeInstanceOf(CreateAutomationCommand);
    expect(command.scope).toBe(owner);
    expect(command.input).toMatchObject({
      projectId: PROJECT,
      hostId: HOST,
      place: 'host',
      agent: 'claude-code',
      repositories: [{ installationId: INSTALLATION, githubRepoId: 718293645 }],
      launch: { permission: 'auto' },
      active: true,
      triggers: [{ source: 'schedule', frequency: 'weekly', days: [0], hour: 22 }],
    });
    expect(result.content).toContain(`Saved automation ${AUTOMATION} "Weekly lockfile audit"`);
  });

  // What breaks this: a call the editor would refuse reaching the person as
  // a card, or saved half right.
  it('refuses what the shared schema refuses before any card, naming the field', async () => {
    const { call, request, commandBus } = setup('auto');
    const result = await call('automations_create', { ...CREATE, host_id: undefined });
    expect(result.isError).toBe(true);
    expect(result.content).toContain('place');
    expect(request).not.toHaveBeenCalled();
    expect(commandBus.execute).not.toHaveBeenCalled();
  });

  // What breaks this: an automation saved with a trigger that can never fire
  // for it (a webhook URL and a Slack message start only a routine).
  it('takes no webhook or Slack trigger, which start only a routine', async () => {
    for (const trigger of [{ source: 'webhook' }, { source: 'slack', channels: ['C01'] }]) {
      const { call, request, commandBus } = setup('full');
      const result = await call('automations_create', { ...CREATE, triggers: [trigger] });
      expect(result.isError).toBe(true);
      expect(request).not.toHaveBeenCalled();
      expect(commandBus.execute).not.toHaveBeenCalled();
    }
  });

  // What breaks this: an agent at full permission set running unattended on a
  // standing grant or Auto's reviewer.
  it('asks on a card of its own for an automation at full permission, but under Full access', async () => {
    for (const permission of ['ask', 'auto'] as const) {
      const { call, request } = setup(permission);
      await call('automations_create', { ...CREATE, permission: 'full' });
      expect(request.mock.calls[0]?.[0]).toMatchObject({ perCallOnly: true });
      expect(request.mock.calls[0]?.[0].summary).toContain('at full permission');
    }
    const full = setup('full');
    await full.call('automations_create', { ...CREATE, permission: 'full' });
    expect(full.request).not.toHaveBeenCalled();
    expect(full.commandBus.execute).toHaveBeenCalledTimes(1);
  });
});

describe('automations_run', () => {
  // What breaks this: another run of a full-permission agent let through by
  // a standing grant or Auto's reviewer.
  it('asks on a card of its own to run an automation at full permission, but under Full access', async () => {
    const { call, request } = setup('auto', 'session', 'full');
    await call('automations_run', { automation_id: AUTOMATION });
    expect(request.mock.calls[0]?.[0]).toMatchObject({ perCallOnly: true });
    expect(request.mock.calls[0]?.[0].summary).toBe(
      'Run automation "Weekly lockfile audit" now, at full permission',
    );
  });

  it('asks first under Auto, then runs through run-automation keyed on the call', async () => {
    const asked = setup('auto');
    await asked.call('automations_run', { automation_id: AUTOMATION });
    expect(asked.request.mock.calls[0]?.[0].summary).toBe(
      'Run automation "Weekly lockfile audit" now',
    );
    expect(asked.commandBus.execute).not.toHaveBeenCalled();

    const { call, commandBus } = setup('full');
    const result = await call('automations_run', { automation_id: AUTOMATION });
    const [command] = commandBus.execute.mock.calls[0] as [RunAutomationCommand];
    expect(command).toBeInstanceOf(RunAutomationCommand);
    expect(command).toMatchObject({ scope: owner, automationId: AUTOMATION });
    expect(command.idempotencyKey).toMatch(/^bot:turn-1:/);
    expect(result.content).toContain('run run-1');
  });

  // What breaks this: a bot's own routine run as an automation, or a card
  // raised for an id that names none.
  it('refuses a routine’s id by id, before any card', async () => {
    const { call, request, commandBus } = setup('auto', 'bot');
    const result = await call('automations_run', { automation_id: AUTOMATION });
    expect(result.isError).toBe(true);
    expect(result.content).toContain(`No automation has the id ${AUTOMATION}`);
    expect(request).not.toHaveBeenCalled();
    expect(commandBus.execute).not.toHaveBeenCalled();
  });

  // The bot reads the same words whatever failed; the cause is for whoever debugs it.
  it('keeps why the automation could not be read under its refusal', async () => {
    const { factory, queryBus, context } = setup('auto');
    const failure = new Error('connection terminated');
    queryBus.execute.mockRejectedValue(failure);
    const run = factory.definitions().find((definition) => definition.name === 'automations_run');
    const raised = await run
      ?.ask({ automation_id: AUTOMATION }, context, causeOf('hostTooOld', { host: 'b2' }))
      .catch((error: unknown) => error);
    expect(raised).toHaveProperty('cause', failure);
  });
});
