import { emptyScope } from '@oppenheimer/backend-authz';
import type { HostId, SessionId } from '@oppenheimer/shared';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../../__tests__/ids.spec-support';
import { commandBusFake, queryBusFake } from '../../../../../__tests__/nest-fakes.spec-support';
import { DriveSessionTerminalCommand } from '../../../../../sessions/commands/drive-session-terminal/drive-session-terminal.command';
import { CALL_CLOCK } from '../../../../__tests__/call-clock.spec-support';
import { codedReason } from '../../../../__tests__/coded-reason.spec-support';
import type { BotToolContext } from '../../../../application/tools/bot-tool.factory';
import { NO_PERMISSIONS } from '../../../../domain/approvals/bot-tool-permission.policy';
import {
  STEP_OUTCOME_DATA_KEY,
  stepOutcomeOfData,
} from '../../../../domain/messages/bot-step-outcome.policy';
import { BotTurnBudget } from '../../../../domain/turns/bot-turn-budget.policy';
import { BotHostTargetResolver } from '../hosts/bot-host-target.resolver';
import { BotTerminalToolsFactory } from '../sessions/bot-terminal-tools.factory';

const HOST = testId<HostId>('d0c6e4f2-3041-4c5d-8e6f-70819203b4c5');
const OTHER_HOST = testId<HostId>('e1d7f503-4152-4d6e-9f70-8192a3b4c5d6');
const SESSION = '3f0d9e2c-6a4b-4e9a-9c3d-7b1e5a2f8c40';

function setup(
  outcome?: unknown,
  hostOfSession: () => string | null = () => HOST,
  permission: BotToolContext['permission'] = 'auto',
) {
  const request = vi.fn().mockResolvedValue({ status: 'requested', approvalId: 'a-1' });
  const context: BotToolContext = {
    owner: emptyScope(testId('owner-1'), testId('org-1')),
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    conversationId: 'bot-1',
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
    execute: vi.fn(async (query: { hostId?: HostId; sessionId?: SessionId }) => {
      if (query.sessionId === SESSION) return { hostId: hostOfSession() };
      if (query.hostId === OTHER_HOST) return { host: { name: 'build-03' } };
      if (query.hostId !== HOST) throw new Error('not found');
      return { host: { name: 'build-02' } };
    }),
  };
  const commandBus = {
    execute: vi.fn().mockResolvedValue(
      outcome ?? {
        kind: 'screen',
        screen: { screen: 'jordi@build-02:~$ ', matched: true, waitedMs: 300 },
      },
    ),
  };
  const factory = new BotTerminalToolsFactory(
    commandBusFake(commandBus.execute),
    new BotHostTargetResolver(queryBusFake(queryBus.execute)),
  );
  const call = (name: string, input: unknown) => {
    const tool = factory.definitions().find((definition) => definition.name === name);
    if (!tool) throw new Error(`no ${name}`);
    return tool.bind(context).run(input, { signal: new AbortController().signal });
  };
  return { call, request, commandBus };
}

describe('terminal tools', () => {
  it('asks before typing, with what it will type on the card', async () => {
    const { call, request, commandBus } = setup();
    await call('type_in_terminal', { session_id: SESSION, text: 'ssh build-02', keys: ['Enter'] });
    const asked = request.mock.calls[0]?.[0];
    expect(asked.summary).toBe(`Type \`ssh build-02\` then Enter in terminal ${SESSION}`);
    expect(asked.subject).toMatchObject({ kind: 'session', key: SESSION });
    expect(commandBus.execute).not.toHaveBeenCalled();
  });

  // What breaks this: words about a terminal the bot typed into with no line in
  // the chat saying which, or with one for typing its host refused.
  it.each([
    ['it answered', undefined, SESSION],
    ['its host went quiet, maybe after typing', { kind: 'timed_out' }, SESSION],
    ['it failed, maybe after typing', { kind: 'failed', code: 'TMUX_001' }, SESSION],
    ['its host refused', { kind: 'failed', code: 'SESS_003' }, undefined],
    ['its host is offline', { kind: 'host_offline' }, undefined],
    ['its runner is too old', { kind: 'not_supported' }, undefined],
  ])('hands the chat the terminal it may have typed into: %s', async (_, outcome, named) => {
    const typing = { session_id: SESSION, text: 'ls', keys: ['Enter'] };
    const typed = await setup(outcome, undefined, 'full').call('type_in_terminal', typing);
    expect(typed.data?.sessionId).toBe(named);
  });

  // Reading types nothing, so it runs at once, waiting the default.
  it('reads without asking', async () => {
    const { call, request, commandBus } = setup();
    const result = await call('read_terminal', { session_id: SESSION, wait_for: '\\$ $' });
    expect(request).not.toHaveBeenCalled();
    const command = commandBus.execute.mock.calls[0]?.[0];
    expect(command).toBeInstanceOf(DriveSessionTerminalCommand);
    expect(command.request).toEqual({ waitFor: '\\$ $', waitSeconds: 2 });
    expect(JSON.stringify(result)).toContain('jordi@build-02');
    expect(stepOutcomeOfData(result.data?.[STEP_OUTCOME_DATA_KEY])).toBeNull();
  });

  // The same host check as run_command: no card for a made-up host.
  it('opens no terminal on a host that is not the owner’s', async () => {
    const { call, request } = setup();
    const result = await call('open_terminal', {
      folder: '/home/jordi',
      host_id: '00000000-0000-0000-0000-000000000000',
    });
    expect(request).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).toContain('is not one of the person');
  });

  // What breaks this: a card that names no host, or not the one the terminal opens on.
  it.each([
    ['the host it names', { host_id: OTHER_HOST }, 'build-03'],
    ['the home host when it names none', {}, 'build-02'],
  ])('asks to open a terminal on %s, by its name', async (_, named, host) => {
    const { call, request, commandBus } = setup();
    await call('open_terminal', { folder: '/home/jordi', ...named });
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({ summary: `Open a terminal on ${host} in /home/jordi` }),
    );
    expect(commandBus.execute).not.toHaveBeenCalled();
  });

  // What breaks this: a terminal nobody could read drawn as read.
  it.each([
    [{ kind: 'host_offline' }, 'build-02 is offline'],
    [
      { kind: 'failed', code: 'SESS_003', detail: 'tmux: no server' },
      'build-02 refused: the terminal is not running',
    ],
    [
      { kind: 'failed', code: 'TMUX_001', detail: 'can’t find pane' },
      'It may have been done, but build-02 failed: can’t find pane',
    ],
  ])('says for the chat why the host did not answer: %j', async (outcome, reason) => {
    const { data } = await setup(outcome).call('read_terminal', { session_id: SESSION });
    expect(stepOutcomeOfData(data?.[STEP_OUTCOME_DATA_KEY])).toMatchObject({
      kind: 'failed',
      reason,
    });
  });

  it.each<[string, unknown, () => string | null, RegExp]>([
    ['has no host', { kind: 'failed', code: 'EXEC_007' }, () => null, /not a blank terminal/],
    [
      'cannot be read any more',
      { kind: 'timed_out' },
      () => {
        throw new Error('gone');
      },
      /^The session’s host did not answer in time; it may have done it$/,
    ],
  ])('says so too for a session that %s', async (_, outcome, hostOfSession, reason) => {
    const { data } = await setup(outcome, hostOfSession).call('read_terminal', {
      session_id: SESSION,
    });
    const said = codedReason(data);
    expect(said).toMatch(reason);
    expect(said).not.toContain('refused');
  });
});
