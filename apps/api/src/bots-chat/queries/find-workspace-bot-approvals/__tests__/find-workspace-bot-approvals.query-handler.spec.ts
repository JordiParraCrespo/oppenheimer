import { type AccessScope, emptyScope } from '@oppenheimer/backend-authz';
import { type BotId, WORKSPACE_BOT_APPROVALS_MAX } from '@oppenheimer/shared';
import { testId } from '../../../../__tests__/ids.spec-support';
import { botRepositoryFake } from '../../../../bots/__tests__/bots-ports.spec-support';
import type { BotNameReader } from '../../../../bots/database/bot.repository.port';
import { botApprovalRepositoryFake } from '../../../__tests__/bot-chat-ports.spec-support';
import type { BotApprovalRepositoryPort } from '../../../database/bot-approval.repository.port';
import { BotApprovalEntity } from '../../../domain/approvals/bot-approval.entity';
import { FindWorkspaceBotApprovalsQuery } from '../find-workspace-bot-approvals.query';
import { FindWorkspaceBotApprovalsQueryHandler } from '../find-workspace-bot-approvals.query-handler';

/**
 * The Inbox's pending approvals across bots: both reads go
 * through the caller's scope, each card carries its bot's name, and a card
 * whose bot the caller cannot see is left out rather than shown nameless.
 * The SQL (status, order, workspace) is the integration suite's.
 */
const scope: AccessScope = emptyScope(testId('user-1'), testId('org-1'));

function approval(botId: BotId) {
  return BotApprovalEntity.request({
    organizationId: testId('org-1'),
    botId,
    turnId: 'turn-1',
    tool: 'sessions_start',
    input: {},
    summary: 'Start a session',
  });
}

function setup(found: BotApprovalEntity[], bots: { id: string; name: string }[]) {
  const approvals: Pick<BotApprovalRepositoryPort, 'findInWorkspace'> = {
    findInWorkspace: vi.fn(async () => found),
  };
  const botRepo: BotNameReader = {
    namesById: vi.fn(async () => new Map(bots.map((bot) => [bot.id, bot.name]))),
  };
  const handler = new FindWorkspaceBotApprovalsQueryHandler(
    botRepositoryFake(botRepo),
    botApprovalRepositoryFake(approvals),
  );
  return { handler, approvals, botRepo };
}

describe('FindWorkspaceBotApprovalsQueryHandler', () => {
  it("names each card's bot, in the order the store read them, through the caller's scope", async () => {
    const ops = approval(testId('bot-ops'));
    const docs = approval(testId('bot-docs'));
    const { handler, botRepo } = setup(
      [ops, docs],
      [
        { id: 'bot-docs', name: 'Docs' },
        { id: 'bot-ops', name: 'Ops' },
      ],
    );

    const found = await handler.execute(new FindWorkspaceBotApprovalsQuery(scope, 'pending'));

    expect(found).toEqual([
      { approval: ops, botName: 'Ops' },
      { approval: docs, botName: 'Docs' },
    ]);
    expect(botRepo.namesById).toHaveBeenCalledWith(scope);
  });

  /**
   * Past 100 pending cards (one per bot, so past 100 bots) the oldest left
   * the Inbox. Pending is read whole; a history status keeps its cap.
   */
  it('reads every pending card, and only the newest of a decided status', async () => {
    const { handler, approvals } = setup([], []);

    await handler.execute(new FindWorkspaceBotApprovalsQuery(scope, 'pending'));
    await handler.execute(new FindWorkspaceBotApprovalsQuery(scope, 'denied'));

    expect(vi.mocked(approvals.findInWorkspace).mock.calls).toEqual([
      [scope, 'pending', null],
      [scope, 'denied', WORKSPACE_BOT_APPROVALS_MAX],
    ]);
  });

  it('leaves out a card whose bot the caller cannot read', async () => {
    const { handler } = setup([approval(testId('bot-hidden'))], [{ id: 'bot-ops', name: 'Ops' }]);
    await expect(
      handler.execute(new FindWorkspaceBotApprovalsQuery(scope, 'pending')),
    ).resolves.toEqual([]);
  });
});
