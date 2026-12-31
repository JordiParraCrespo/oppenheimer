import { emptyScope } from '@oppenheimer/backend-authz';
import type { HostId } from '@oppenheimer/shared';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../../__tests__/ids.spec-support';
import { commandBusFake, queryBusFake } from '../../../../../__tests__/nest-fakes.spec-support';
import { watchUnexpectedCalls } from '../../../../../__tests__/port-fake.spec-support';
import { UseHostComputerCommand } from '../../../../../sessions/modules/host-access/commands/use-host-computer/use-host-computer.command';
import { approvedWriteFake } from '../../../../__tests__/bots-chat-collaborators.spec-support';
import { CALL_CLOCK } from '../../../../__tests__/call-clock.spec-support';
import { codedReason } from '../../../../__tests__/coded-reason.spec-support';
import type { BotToolContext } from '../../../../application/tools/bot-tool.factory';
import { NO_PERMISSIONS } from '../../../../domain/approvals/bot-tool-permission.policy';
import {
  STEP_OUTCOME_DATA_KEY,
  stepOutcomeOfData,
} from '../../../../domain/messages/bot-step-outcome.policy';
import { BotTurnBudget } from '../../../../domain/turns/bot-turn-budget.policy';
import { approvedCommandIdOf } from '../hosts/approved-command-id.policy';
import { BotComputerToolsFactory } from '../hosts/bot-computer-tools.factory';
import { BotHostTargetResolver } from '../hosts/bot-host-target.resolver';

const watch = watchUnexpectedCalls();

const HOST = testId<HostId>('d0c6e4f2-3041-4c5d-8e6f-70819203b4c5');

function setup(overrides: Partial<BotToolContext> = {}, outcome?: unknown) {
  const request = vi.fn().mockResolvedValue({ status: 'requested', approvalId: 'a-1' });
  const context: BotToolContext = {
    owner: emptyScope(testId('owner-1'), testId('org-1')),
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    conversationId: 'bot-1',
    turnId: 'turn-1',
    homeHostId: HOST,
    timeZone: 'Europe/Madrid',
    permission: 'full',
    permissions: NO_PERMISSIONS,
    budget: new BotTurnBudget(),
    clock: CALL_CLOCK,
    credentialScopes: null,
    seesImages: true,
    approvals: { request },
    ...overrides,
  };
  const queryBus = {
    execute: vi.fn(async (query: { hostId?: HostId }) => {
      if (query.hostId !== HOST) throw new Error('not found');
      return { host: { name: 'studio' } };
    }),
  };
  const commandBus = {
    execute: vi.fn().mockResolvedValue(
      outcome ?? {
        kind: 'screen',
        screen: { image: 'c2NyZWVu', width: 1280, height: 800 },
      },
    ),
  };
  const tool = new BotComputerToolsFactory(
    commandBusFake(commandBus.execute),
    new BotHostTargetResolver(queryBusFake(queryBus.execute)),
  ).definitions()[0];
  if (!tool) throw new Error('no use_computer');
  const call = (input: unknown) =>
    tool.bind(context).run(input, { signal: new AbortController().signal });
  return { tool, call, request, commandBus, context };
}

describe('use_computer', () => {
  // The screenshot is the whole point of a step: it must reach the model as
  // an image, and the words must say what size to point in.
  it('answers a step with the screen as an image the model reads', async () => {
    const { call, commandBus } = setup();
    const result = await call({ action: 'click', x: 640, y: 412 });
    const command = commandBus.execute.mock.calls[0]?.[0];
    expect(command).toBeInstanceOf(UseHostComputerCommand);
    expect(command.hostId).toBe(HOST);
    expect(command.request).toEqual({ action: 'click', x: 640, y: 412 });
    expect(result.images).toEqual([{ mimeType: 'image/jpeg', data: 'c2NyZWVu' }]);
    expect(result.content).toContain('1280 by 800');
    expect(result.content).not.toContain('c2NyZWVu');
    expect(stepOutcomeOfData(result.data?.[STEP_OUTCOME_DATA_KEY])).toBeNull();
  });

  // One card per host, not per click: "always" on it must cover the next step.
  it('asks under Auto, once for the host’s screen', async () => {
    const { call, request, commandBus } = setup({ permission: 'auto' });
    await call({ action: 'type', text: 'hello' });
    const asked = request.mock.calls[0]?.[0];
    expect(asked.summary).toBe('Type `hello` on the screen of studio');
    expect(asked.subject).toMatchObject({ kind: 'host_screen', key: HOST });
    expect(commandBus.execute).not.toHaveBeenCalled();
  });

  // What breaks this: a Send or Buy click riding the screen's "always" grant
  // under Ask or Auto (#1352), or Full access raising a card for it.
  it('asks for a step that commits on a card of its own under Ask and Auto, past the screen’s grant', async () => {
    const grant = {
      tool: 'use_computer',
      subject: { kind: 'host_screen', key: HOST, label: 'the screen of studio' },
    };
    const step = { action: 'click', x: 980, y: 742, commits: 'Pay 42,10 EUR' };
    for (const permission of ['ask', 'auto'] as const) {
      const { call, request, commandBus } = setup({
        permission,
        permissions: { ...NO_PERMISSIONS, grants: [grant] },
      });
      await call(step);
      const asked = request.mock.calls[0]?.[0];
      expect(asked.summary).toBe('Click at (980, 742) on the screen of studio: Pay 42,10 EUR');
      expect(asked.perCallOnly).toBe(true);
      expect(commandBus.execute).not.toHaveBeenCalled();
    }
    const full = setup({ permission: 'full' });
    await full.call(step);
    expect(full.request).not.toHaveBeenCalled();
    expect(full.commandBus.execute.mock.calls[0]?.[0].request).toEqual({
      action: 'click',
      x: 980,
      y: 742,
    });
  });

  // A model that cannot read the screenshot would click blind: it is told
  // so before any card is raised or anything moves.
  it('refuses a model that reads no images, before a card or an action', async () => {
    const { call, request, commandBus } = setup({ permission: 'auto', seesImages: false });
    const result = await call({ action: 'screenshot' });
    expect(result.isError).toBe(true);
    expect(result.content).toContain('cannot read images');
    expect(request).not.toHaveBeenCalled();
    expect(commandBus.execute).not.toHaveBeenCalled();
  });

  it('refuses an action missing what it needs, without touching the host', async () => {
    const { call, commandBus } = setup();
    const result = await call({ action: 'drag', x: 1, y: 1 });
    expect(result.content).toBe('drag needs x, y, to_x and to_y.');
    expect(commandBus.execute).not.toHaveBeenCalled();
  });

  // An approved call runs after its turn, where no model reads an image, and
  // may be retried: it carries the approval's own command id and no picture.
  it('carries out an approved call once, by the approval’s id, with no image', async () => {
    const { tool, commandBus, context } = setup({ seesImages: undefined });
    const { approvals: _approvals, permissions: _permissions, ...approved } = context;
    const result = await tool.runApproved(
      { action: 'click', x: 5, y: 6, host_id: HOST },
      { ...approved, approvalId: 'approval-9', ...watch(approvedWriteFake()) },
      new AbortController().signal,
    );
    expect(commandBus.execute.mock.calls[0]?.[0].commandId).toBe(
      approvedCommandIdOf('computer.act', 'approval-9'),
    );
    expect(result.modelImages).toBeUndefined();
    expect(result.content).toContain('action screenshot');
  });

  // A screen that is off is the bot's to turn on when the person asked for
  // the work, and the answer says nothing happened.
  it('answers the host’s refusal with how to turn the screen on itself', async () => {
    const { call } = setup(
      {},
      { kind: 'failed', code: 'COMPUTER_001', detail: 'runner computer on' },
    );
    const result = await call({ action: 'screenshot' });
    expect(result.content).toContain('COMPUTER_001');
    expect(result.content).toContain('Nothing was done.');
    expect(result.content).toContain('set_host_settings');
    expect(result.images).toBeUndefined();
  });

  // The next step follows the runner's detail, so it is not read as part of
  // what the refusal means (it was inside the parenthesis before).
  it('puts an out-of-screen action’s next step after the host’s detail', async () => {
    const { call } = setup({}, { kind: 'failed', code: 'COMPUTER_003', detail: 'x past 1440' });
    const { content } = await call({ action: 'screenshot' });
    expect(content).toContain('x past 1440');
    expect(content.indexOf('Take a screenshot')).toBeGreaterThan(content.indexOf('x past 1440'));
  });

  // A step that failed on the way may have clicked: never "refused".
  it.each([
    ['COMPUTER_002', /^studio refused: (?!raw)/],
    ['COMPUTER_004', /^It may have been done, but studio failed: raw$/],
  ])('says for the chat what %s came to', async (code, reason) => {
    const { call } = setup({ permission: 'full' }, { kind: 'failed', code, detail: 'raw' });
    const { data } = await call({ action: 'click', x: 1, y: 1 });
    expect(codedReason(data)).toMatch(reason);
  });
});
