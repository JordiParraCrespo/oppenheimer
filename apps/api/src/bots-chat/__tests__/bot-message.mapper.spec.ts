import { testId } from '../../__tests__/ids.spec-support';
import { BotMessageMapper } from '../database/bot-message.mapper';
import { BotApprovalEntity } from '../domain/approvals/bot-approval.entity';
import { approvalFinishedTurn, stoppedLine } from '../domain/approvals/bot-approval.policy';
import { BotGoalEntity } from '../domain/follow-ups/bot-goal.entity';
import { goalPauseLine } from '../domain/follow-ups/bot-goal.policy';
import { BotMessageEntity } from '../domain/messages/bot-message.entity';
import { failedBecause } from '../domain/messages/bot-step-outcome.policy';
import { BotMessageResponseMapper } from '../dtos/bot-message-response.mapper';

/** The turn that reports an approved call that answered it did not do its work, for `reason`. */
function reported(reason: string) {
  const approval = BotApprovalEntity.request({
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    turnId: 'turn-1',
    tool: 'sessions_start',
    input: {},
    summary: 'Start it',
  });
  const { opening } = approvalFinishedTurn(
    {
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      requestedByUserId: testId('user-1'),
      provider: 'anthropic',
      model: 'm',
      effort: null,
      timeZone: null,
      credentialScopes: null,
    },
    approval,
    'Ana',
    { content: reason, isError: false, outcome: failedBecause(reason) },
  );
  return { approval, opening };
}

/**
 * A chat's lines from the row back to the response, each as the rule that
 * writes it makes it: what the read narrows away, the chat cannot draw. Every
 * kind and field is `bot-message-event.mapper.spec.ts`'s.
 */
describe('an approval line through the mapper', () => {
  /** The regression: Postgres refuses the report of a failed call, so the chat shows it running for good. */
  it('stores why a call failed without what Postgres refuses in a vendor’s words', () => {
    const { opening } = reported('bad\u0000path');
    expect(new BotMessageMapper().toPersistence(opening).event).toMatchObject({
      reason: 'badpath',
    });
  });

  /** The regression: the read narrowed the card's id away, so a chat that drew the decision early drew it twice. */
  it('keeps the card it decided, and how, from the row back to the response', () => {
    const approval = BotApprovalEntity.request({
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      turnId: 'turn-1',
      tool: 'sessions_start',
      input: {},
      summary: 'Start it',
    });
    approval.deny(testId('user-1'), new Date());
    const mapper = new BotMessageMapper();
    const record = mapper.toPersistence(stoppedLine(approval, 'Ana'));
    record.createdAt = new Date();
    record.updatedAt = record.createdAt;
    // What the jsonb column hands back: a plain object.
    record.event = JSON.parse(JSON.stringify(record.event));
    const read = new BotMessageResponseMapper().toResponse(mapper.toDomain(record));
    expect(read.event).toMatchObject({
      kind: 'approval',
      outcome: 'stopped',
      approvalId: approval.id,
    });
  });

  /** The regression: the read dropped the stage, so the report's "Done: …" read "You approved: …" a second time. */
  it('keeps which of an approved call’s two lines it is, and why it failed, from the row back to the response', () => {
    const { approval, opening } = reported('Exit code 1');
    const mapper = new BotMessageMapper();
    const record = mapper.toPersistence(opening);
    record.createdAt = new Date();
    record.updatedAt = record.createdAt;
    record.event = JSON.parse(JSON.stringify(record.event));
    expect(new BotMessageResponseMapper().toResponse(mapper.toDomain(record)).event).toMatchObject({
      kind: 'approval',
      approvalId: approval.id,
      stage: 'finished',
      reason: 'Exit code 1',
    });
  });
});

describe('a goal line through the mapper', () => {
  /** The regression: a goal with no limit read back as one of 0, so the chat said "continuation 13 of 0". */
  it('keeps a goal with no limit as one with none, from the row back to the response', () => {
    const goal = BotGoalEntity.set({
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      originTurnId: 'turn-0',
      objective: 'Tag every invoice',
      tokenBudget: null,
      credentialScopes: null,
      timeZone: null,
    });
    goal.pause('usage_limit', null, new Date());
    const mapper = new BotMessageMapper();
    const record = mapper.toPersistence(goalPauseLine(goal, 'paused'));
    record.createdAt = new Date();
    record.updatedAt = record.createdAt;
    record.event = JSON.parse(JSON.stringify(record.event));
    const read = new BotMessageResponseMapper().toResponse(mapper.toDomain(record));
    expect(read.event).toMatchObject({
      kind: 'goal',
      activity: 'paused',
      limit: null,
      reason: 'usage_limit',
    });
  });
});

describe('a compaction line through the mapper', () => {
  /** The regression: a kind the reader does not know read back as no event, so the chat drew nothing. */
  it('keeps the tokens before and after, from the row back to the response', () => {
    const mapper = new BotMessageMapper();
    const record = mapper.toPersistence(
      BotMessageEntity.createNew({
        organizationId: testId('org-1'),
        botId: testId('bot-1'),
        turnId: 'turn-1',
        role: 'event',
        content: 'Earlier in this turn…',
        event: { kind: 'compaction', tokensBefore: 92_000, tokensAfter: 21_000 },
        steps: [],
        position: 2,
      }),
    );
    record.createdAt = new Date();
    record.updatedAt = record.createdAt;
    record.event = JSON.parse(JSON.stringify(record.event));
    expect(new BotMessageResponseMapper().toResponse(mapper.toDomain(record)).event).toEqual({
      kind: 'compaction',
      tokensBefore: 92_000,
      tokensAfter: 21_000,
    });
  });
});

describe('a pending media through the mapper', () => {
  // Breaks if the quote a voice note or a photo sent as a reply waits with
  // is lost on the way to the row, so the turn reads the media without it.
  it('keeps the quote a pending media carries, and reads a row without one as before', () => {
    const mapper = new BotMessageMapper();
    const opening = BotMessageEntity.createNew({
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      turnId: 'turn-1',
      role: 'user',
      content: '[voice note]',
      steps: [],
      position: 0,
      pendingMedia: { kind: 'whatsapp_voice_note', quote: 'Three flights to Lisbon' },
    });
    const record = mapper.toPersistence(opening);
    record.createdAt = new Date();
    record.updatedAt = record.createdAt;
    record.pendingMedia = JSON.parse(JSON.stringify(record.pendingMedia));
    expect(mapper.toDomain(record).pendingMedia).toEqual({
      kind: 'whatsapp_voice_note',
      quote: 'Three flights to Lisbon',
    });

    record.pendingMedia = { kind: 'whatsapp_image' };
    expect(mapper.toDomain(record).pendingMedia).toEqual({ kind: 'whatsapp_image' });
  });
});
