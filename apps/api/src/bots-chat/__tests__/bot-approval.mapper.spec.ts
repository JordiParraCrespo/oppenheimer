import { testId } from '../../__tests__/ids.spec-support';
import { BotApprovalEntity } from '../domain/approvals/bot-approval.entity';
import { causeOf } from '../domain/messages/bot-step-cause.policy';
import { BotApprovalResponseMapper } from '../dtos/bot-approval-response.mapper';

/**
 * The workspace read's card is the per-bot card plus whose it is: the Inbox
 * names the bot and finds the session's project from `sessionId`, and every
 * field the per-bot card has is still there.
 */
describe('BotApprovalResponseMapper.toWorkspaceResponse', () => {
  it('adds the bot, its name and the session to the card', () => {
    const approval = BotApprovalEntity.request({
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      turnId: 'turn-1',
      tool: 'sessions_start',
      input: { task: 'Fix it' },
      summary: 'Start Claude Code',
      because: causeOf('rulesUnchecked'),
    });
    approval.approve(testId('user-1'), new Date('2026-10-26T10:00:00Z'));
    approval.recordResult('Started', false, testId('session-1'));
    const mapper = new BotApprovalResponseMapper();
    expect(mapper.toResponse(approval).reviewCause).toEqual(causeOf('rulesUnchecked'));

    expect(mapper.toWorkspaceResponse(approval, 'Ops')).toEqual({
      ...mapper.toResponse(approval),
      botId: 'bot-1',
      botName: 'Ops',
      sessionId: 'session-1',
    });
  });
});
