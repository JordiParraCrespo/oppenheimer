import { testId } from '../../../__tests__/ids.spec-support';
/**
 * `show_visual`. What breaks this: a spec that is not a visual reaching the
 * chat (where the console would have to guess), a refusal that does not name
 * the block at fault (so the model cannot fix it), the visual lost on its way
 * to the stored step, or a turn that draws without end.
 */

import { emptyScope } from '@oppenheimer/backend-authz';
import { flagEvaluatorFake } from '../../../feature-flags/__tests__/feature-flags-ports.spec-support';
import { CALL_CLOCK } from '../../__tests__/call-clock.spec-support';
import { NO_PERMISSIONS } from '../../domain/approvals/bot-tool-permission.policy';
import {
  toVisual,
  VISUAL_DATA_KEY,
  VISUALS_PER_TURN,
} from '../../domain/messages/bot-visual.policy';
import { BotTurnBudget } from '../../domain/turns/bot-turn-budget.policy';
import type { BotApprovalRequesterPort } from '../approvals/bot-approval-requester.port';
import { BotVisualToolsFactory } from '../messages/bot-visual-tools.factory';
import type { BotToolContext } from '../tools/bot-tool.factory';

function setup() {
  const context: BotToolContext = {
    owner: emptyScope(testId('owner-1'), testId('org-1')),
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    conversationId: 'bot-1',
    turnId: 'turn-1',
    homeHostId: null,
    timeZone: 'UTC',
    permission: 'auto',
    permissions: NO_PERMISSIONS,
    approvals: { request: vi.fn<BotApprovalRequesterPort['request']>() },
    budget: new BotTurnBudget(),
    clock: CALL_CLOCK,
    credentialScopes: null,
  };
  const flags = { htmlOn: true };
  const evaluator = flagEvaluatorFake({ isEnabled: vi.fn(() => flags.htmlOn) });
  const [showVisual] = new BotVisualToolsFactory(evaluator).definitions();
  const bound = showVisual.bind(context);
  const call = (input: unknown) => bound.run(input, { signal: new AbortController().signal });
  return Object.assign(call, { flags });
}

const deploys = {
  title: 'Deploys this week',
  blocks: [
    { type: 'metrics', items: [{ label: 'Deploys', value: 38, delta: 6 }] },
    { type: 'bar', labels: ['Mon', 'Tue'], series: [{ label: 'api', values: [4, 7] }] },
  ],
};

describe('BotVisualToolsFactory', () => {
  it('shows a valid visual and carries it, checked, to the stored step', async () => {
    const call = setup();
    const result = await call(deploys);

    expect(result.isError).toBe(false);
    expect(result.content).toContain('"Deploys this week", metrics, bar');
    const stored = toVisual(result.data?.[VISUAL_DATA_KEY]);
    expect(stored?.blocks.map((block) => block.type)).toEqual(['metrics', 'bar']);
  });

  it('refuses a spec that is not a visual, naming each fault by its path', async () => {
    const call = setup();
    const result = await call({
      title: 'Broken',
      blocks: [{ type: 'line', labels: ['a', 'b', 'c'], series: [{ label: 'x', values: [1, 2] }] }],
    });

    expect(result.isError).toBe(true);
    expect(result.content).toContain('blocks[0].series[0].values: has 2 values for 3 labels');
    expect(result.data?.[VISUAL_DATA_KEY]).toBeUndefined();
  });

  // Off is how a workspace keeps the model's own code out of its console.
  it('refuses an html block when the workspace turned HTML in visuals off', async () => {
    const call = setup();
    const page = { title: 'Sim', blocks: [{ type: 'html', html: '<canvas></canvas>' }] };
    expect((await call(page)).isError).toBe(false);
    call.flags.htmlOn = false;
    const refused = await call(page);
    expect(refused.isError).toBe(true);
    expect(refused.content).toContain('HTML in visuals turned off');
    expect((await call(deploys)).isError).toBe(false);
  });

  it(`stops a turn at ${VISUALS_PER_TURN} visuals`, async () => {
    const call = setup();
    for (let i = 0; i < VISUALS_PER_TURN; i++) expect((await call(deploys)).isError).toBe(false);
    const over = await call(deploys);
    expect(over.isError).toBe(true);
    expect(over.content).toContain('Answer in words');
  });
});

// What breaks this: a bot answering on Telegram, WhatsApp, Slack or in a
// GitHub comment offered show_visual, which nothing there draws, while its
// description asks for the figures to go in it and not be repeated: the
// person would read what the figures mean without ever seeing them.
it('is not offered on a turn whose reply goes out as text', () => {
  const [showVisual] = new BotVisualToolsFactory(
    flagEvaluatorFake({
      isEnabled: () => true,
    }),
  ).definitions();
  expect(showVisual.notOn).toEqual(
    expect.arrayContaining(['telegram', 'whatsapp', 'slack', 'github']),
  );
  expect(showVisual.notOn).not.toContain('message');
});
