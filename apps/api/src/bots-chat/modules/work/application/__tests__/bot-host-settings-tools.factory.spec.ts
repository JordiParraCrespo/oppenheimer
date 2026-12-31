import type { HostId } from '@oppenheimer/shared';
import { testId } from '../../../../../__tests__/ids.spec-support';

/**
 * `set_host_settings`: a bot turns a host's switches on when the person asks,
 * instead of telling them to type `runner browser on`. Proves what the card
 * says, that only the fields given reach the runner, and that an empty call
 * raises no card. The runner's side (the files written) is
 * `apps/runner/internal/daemon/link_settings_test.go`.
 */

import { emptyScope } from '@oppenheimer/backend-authz';
import { describe, expect, it, vi } from 'vitest';
import { commandBusFake, queryBusFake } from '../../../../../__tests__/nest-fakes.spec-support';
import { SetHostSettingsCommand } from '../../../../../sessions/modules/host-access/commands/set-host-settings/set-host-settings.command';
import { CALL_CLOCK } from '../../../../__tests__/call-clock.spec-support';
import type { BotToolContext } from '../../../../application/tools/bot-tool.factory';
import { NO_PERMISSIONS } from '../../../../domain/approvals/bot-tool-permission.policy';
import {
  STEP_OUTCOME_DATA_KEY,
  stepOutcomeOfData,
} from '../../../../domain/messages/bot-step-outcome.policy';
import { BotTurnBudget } from '../../../../domain/turns/bot-turn-budget.policy';
import { BotHostSettingsToolsFactory } from '../hosts/bot-host-settings-tools.factory';
import { BotHostTargetResolver } from '../hosts/bot-host-target.resolver';

const HOST = testId<HostId>('d0c6e4f2-3041-4c5d-8e6f-70819203b4c5');

function setup(permission: BotToolContext['permission'], outcome?: unknown) {
  const request = vi.fn().mockResolvedValue({ status: 'requested', approvalId: 'a-1' });
  const context: BotToolContext = {
    owner: emptyScope(testId('owner-1'), testId('org-1')),
    organizationId: testId('org-1'),
    botId: testId('BOT-1'),
    conversationId: 'BOT-1',
    turnId: 'turn-1',
    homeHostId: HOST,
    timeZone: 'Europe/Madrid',
    permission,
    permissions: NO_PERMISSIONS,
    budget: new BotTurnBudget(),
    clock: CALL_CLOCK,
    credentialScopes: null,
    approvals: { request },
  };
  const queryBus = {
    execute: vi.fn(async (query: { hostId?: HostId }) => {
      if (query.hostId !== HOST) throw new Error('not found');
      return { host: { name: 'pop-os' } };
    }),
  };
  const commandBus = {
    execute: vi.fn().mockResolvedValue(
      outcome ?? {
        kind: 'set',
        settings: { browser: 'on', computer: 'off', execMode: 'off', execAllow: [] },
      },
    ),
  };
  const factory = new BotHostSettingsToolsFactory(
    commandBusFake(commandBus.execute),
    new BotHostTargetResolver(queryBusFake(queryBus.execute)),
  );
  const tool = factory.definitions()[0];
  if (!tool) throw new Error('no set_host_settings');
  const call = (input: unknown) =>
    tool.bind(context).run(input, { signal: new AbortController().signal });
  return { call, request, commandBus };
}

describe('set_host_settings', () => {
  it('turns the browser on for the person under Full access and says what the host allows now', async () => {
    const { call, commandBus } = setup('full');
    const result = await call({ browser: 'on' });
    const command = commandBus.execute.mock.calls[0]?.[0];
    expect(command).toBeInstanceOf(SetHostSettingsCommand);
    // Only what the call gives: a browser change never resets the exec policy.
    expect(command).toMatchObject({ hostId: HOST, change: { browser: 'on' } });
    expect(Object.keys(command.change)).toEqual(['browser']);
    expect(JSON.stringify(result)).toContain('pop-os now allows: browser on');
    expect(stepOutcomeOfData(result.data?.[STEP_OUTCOME_DATA_KEY])).toBeNull();
  });

  it('asks first under Auto, with what changes on the card, and changes nothing yet', async () => {
    const { call, request, commandBus } = setup('auto');
    await call({ browser: 'on', exec_mode: 'allowlist', exec_allow: ['python3'] });
    expect(request.mock.calls[0]?.[0].summary).toBe(
      'On pop-os: turn the browser for bots on, set commands to allowlist, allow python3',
    );
    expect(commandBus.execute).not.toHaveBeenCalled();
  });

  it('raises no card for a call that changes nothing', async () => {
    const { call, request, commandBus } = setup('auto');
    const result = await call({});
    expect(request).not.toHaveBeenCalled();
    expect(commandBus.execute).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).toContain('give at least one of');
  });

  // What breaks this: switches that were not turned on drawn as turned on.
  it.each([
    [{ kind: 'host_offline' }, 'pop-os is offline'],
    [
      { kind: 'failed', code: 'EXEC_009', detail: 'the list is full. Nothing changed' },
      'pop-os failed: the list is full. Nothing changed',
    ],
    [
      { kind: 'failed', code: 'EXEC_005', detail: 'no space; already saved: browser on' },
      'pop-os failed: no space; already saved: browser on',
    ],
    [
      { kind: 'failed', code: 'COMPUTER_005', detail: 'computer.json cannot be read' },
      'It may have been done, but pop-os failed: computer.json cannot be read',
    ],
    [
      { kind: 'failed', code: 'UNEXPECTED_REPLY' },
      'It may have been done, but pop-os failed: UNEXPECTED_REPLY',
    ],
  ])('says for the chat why nothing was confirmed: %j', async (outcome, reason) => {
    const { data } = await setup('full', outcome).call({ browser: 'on' });
    expect(stepOutcomeOfData(data?.[STEP_OUTCOME_DATA_KEY])).toMatchObject({
      kind: 'failed',
      reason,
    });
  });
});
