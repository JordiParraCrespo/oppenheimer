import { emptyScope } from '@oppenheimer/backend-authz';
import type { HostId } from '@oppenheimer/shared';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../../__tests__/ids.spec-support';
import { commandBusFake, queryBusFake } from '../../../../../__tests__/nest-fakes.spec-support';
import type {
  HostExecOutcome,
  HostExecRun,
} from '../../../../../sessions/modules/host-access/application/host-exec.port';
import { RunHostCommandCommand } from '../../../../../sessions/modules/host-access/commands/run-host-command/run-host-command.command';
import { CALL_CLOCK } from '../../../../__tests__/call-clock.spec-support';
import { codedReason } from '../../../../__tests__/coded-reason.spec-support';
import type { BotToolContext } from '../../../../application/tools/bot-tool.factory';
import { NO_PERMISSIONS } from '../../../../domain/approvals/bot-tool-permission.policy';
import {
  STEP_OUTCOME_DATA_KEY,
  stepOutcomeOfData,
} from '../../../../domain/messages/bot-step-outcome.policy';
import { BotTurnBudget } from '../../../../domain/turns/bot-turn-budget.policy';
import { BotHostCommandToolsFactory } from '../hosts/bot-host-command-tools.factory';
import { BotHostTargetResolver } from '../hosts/bot-host-target.resolver';

const HOST = testId<HostId>('d0c6e4f2-3041-4c5d-8e6f-70819203b4c5');

const RAN = {
  exitCode: 0,
  timedOut: false,
  stdout: 'ok',
  stderr: '',
  cwd: '/w/bots/bot-1',
  durationMs: 3,
};

function setup(
  permission: BotToolContext['permission'],
  answer: HostExecOutcome = { kind: 'ran', run: RAN },
) {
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
  // Only HOST is the owner's: any other id is not found, as FindHostQuery answers it.
  const queryBus = {
    execute: vi.fn(async (query: { hostId?: HostId }) => {
      if (query.hostId !== HOST) throw new Error('not found');
      return { host: { name: 'build-02' } };
    }),
  };
  const commandBus = {
    execute: vi.fn().mockResolvedValue(answer),
  };
  const factory = new BotHostCommandToolsFactory(
    commandBusFake(commandBus.execute),
    new BotHostTargetResolver(queryBusFake(queryBus.execute)),
  );
  const tool = factory.definitions()[0];
  if (!tool) throw new Error('no run_command');
  const call = (input: unknown) =>
    tool.bind(context).run(input, { signal: new AbortController().signal });
  return { call, request, commandBus };
}

describe('run_command', () => {
  // A grant's key is cut to fit its column; a program in it as text would let
  // a yes for one long path cover every program that starts the same way.
  it('keys a standing yes to the program itself, however long its path', async () => {
    const { call, request } = setup('auto');
    const prefix = `/home/jordi/${'a'.repeat(300)}`;
    await call({ argv: [`${prefix}/one.sh`] });
    await call({ argv: [`${prefix}/two.sh`] });
    const [first, second] = request.mock.calls.map(([asked]) => asked.subject);
    expect(first.key).not.toBe(second.key);
    expect(first.key.length).toBeLessThanOrEqual(200);
    expect(first.kind).toBe('host_program');
  });

  it('asks first under Auto, with the command line on the card', async () => {
    const { call, request, commandBus } = setup('auto');
    const { data } = await call({ argv: ['python3', 'report.py'] });
    expect(request.mock.calls[0]?.[0].summary).toBe('Run `python3 report.py` on build-02');
    expect(commandBus.execute).not.toHaveBeenCalled();
    // What tells the chat to say it was asked for, not that it ran.
    expect(stepOutcomeOfData(data?.[STEP_OUTCOME_DATA_KEY])).toEqual({
      kind: 'asked',
      reason: null,
    });
  });

  // What breaks this: "Ran pnpm test" in the person's chat over a command the
  // host refused, or that failed, since the call itself is no error.
  it.each<[string, HostExecOutcome, string | null]>([
    ['ended well', { kind: 'ran', run: RAN }, null],
    ['failed', { kind: 'ran', run: { ...RAN, exitCode: 2 } }, 'Exit code 2'],
    [
      'was killed',
      { kind: 'ran', run: { ...RAN, exitCode: null } as HostExecRun },
      'Ended by a signal',
    ],
    [
      'ran too long',
      { kind: 'ran', run: { ...RAN, exitCode: null, timedOut: true } as HostExecRun },
      'Stopped at its time limit',
    ],
    ['never reached its host', { kind: 'host_offline' }, 'build-02 is offline'],
    ['met an old runner', { kind: 'not_supported' }, 'The runner on build-02 is too old for this'],
    [
      'got no answer',
      { kind: 'timed_out' },
      'build-02 did not answer in time; it may have done it',
    ],
    [
      'was refused',
      { kind: 'failed', code: 'EXEC_002' },
      'build-02 refused: this program is not on the host’s allowlist',
    ],
    [
      'was refused for a reason we have no words for',
      { kind: 'failed', code: 'EXEC_099', detail: 'disk is full' },
      'It may have been done, but build-02 failed: disk is full',
    ],
  ])('says for the chat what became of a command that %s', async (_, answer, reason) => {
    const { data, isError } = await setup('full', answer).call({ argv: ['pnpm', 'test'] });
    expect(isError).toBe(false);
    expect(stepOutcomeOfData(data?.[STEP_OUTCOME_DATA_KEY])?.kind).toBe(
      reason === null ? undefined : 'failed',
    );
    expect(codedReason(data) ?? null).toBe(reason);
  });

  it('runs on the home host, in the bot’s own folder, under Full access', async () => {
    const { call, commandBus } = setup('full');
    await call({ argv: ['ls'] });
    const command = commandBus.execute.mock.calls[0]?.[0];
    expect(command).toBeInstanceOf(RunHostCommandCommand);
    expect(command).toMatchObject({
      hostId: HOST,
      request: { argv: ['ls'], home: 'bot-1', timeoutSeconds: 60 },
    });
  });

  // A real model filled host_id with an all-zero UUID; the card it raised was
  // approved only to fail on "Host not found". No card for a host that is not
  // the owner's: the model is told, and can correct it in the same turn.
  it('raises no card for a host that is not the owner’s, and says how to pick one', async () => {
    const { call, request, commandBus } = setup('auto');
    const result = await call({
      argv: ['python3', '--version'],
      host_id: '00000000-0000-0000-0000-000000000000',
    });
    expect(request).not.toHaveBeenCalled();
    expect(commandBus.execute).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).toContain('is not one of the person');
  });
});
