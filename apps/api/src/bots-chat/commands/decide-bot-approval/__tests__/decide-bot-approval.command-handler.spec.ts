import type { AccessScope } from '@oppenheimer/backend-authz';
import { newId } from '@oppenheimer/backend-ddd';
import type {
  BotApprovalDecision,
  BotStreamEvent,
  OrganizationId,
  Scope,
} from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { watchUnexpectedCalls } from '../../../../__tests__/port-fake.spec-support';
import { botLookupFake } from '../../../../bots/__tests__/bots-ports.spec-support';
import { BotEntity } from '../../../../bots/domain/bot.entity';
import {
  botApprovalRepositoryFake,
  botStreamFake,
  botTurnRepositoryFake,
} from '../../../__tests__/bot-chat-ports.spec-support';
import { CALL_AT, CALL_CLOCK } from '../../../__tests__/call-clock.spec-support';
import type { BotApprovalEffects } from '../../../database/bot-approval.repository.port';
import { BotApprovalEntity } from '../../../domain/approvals/bot-approval.entity';
import { BotTurnEntity } from '../../../domain/turns/bot-turn.entity';
import { DecideBotApprovalCommand } from '../decide-bot-approval.command';
import { DecideBotApprovalCommandHandler } from '../decide-bot-approval.command-handler';

/**
 * Answering a Needs input card. A yes moves the card and
 * stages the job that runs the call in one write (the run itself is
 * `RunApprovedCallCommandHandler`'s spec), keeping the deciding credential's
 * scopes; a no runs nothing and queues, in the same write, a turn opened by
 * an event saying it was denied, with the note, under what both the asking
 * turn's and the decider's scopes cover. A decision that loses the
 * conditional write, or arrives on a card already decided, is `BOTS_016` and
 * announces nothing. The race is the integration suite's.
 */
const scope: AccessScope = {
  userId: newId(),
  organizationId: newId(),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

const watched = watchUnexpectedCalls();

function setup(
  options: {
    decided?: boolean;
    loses?: boolean;
    askedWith?: readonly Scope[] | null;
    perCallOnly?: boolean;
    askingRuns?: boolean;
  } = {},
) {
  const bot = BotEntity.createNew({
    organizationId: scope.organizationId as OrganizationId,
    createdByUserId: scope.userId,
    name: 'Glm Bot',
    description: '',
    avatarColor: 'mint',
    groupId: null,
    homeHostId: null,
    provider: 'glm',
  });
  const asked = BotTurnEntity.queue({
    organizationId: bot.organizationId,
    botId: bot.id,
    requestedByUserId: scope.userId,
    provider: 'glm',
    model: 'glm-5.3',
    effort: null,
    timeZone: 'Europe/Madrid',
    credentialScopes: options.askedWith ?? null,
  });
  const approval = BotApprovalEntity.request({
    organizationId: bot.organizationId,
    botId: bot.id,
    turnId: asked.id,
    tool: 'sessions_start',
    input: { task: 'Fix the test', project_id: 'p-1', where: 'host' },
    summary: 'Start Claude Code on build-02 in acme/xrp: Fix the test',
    subject: { kind: 'project', key: 'p-1', label: 'XRP' },
    perCallOnly: options.perCallOnly,
  });
  if (options.askingRuns) asked.start(new Date());
  if (options.decided) approval.expire(new Date());
  const approvals = watched(
    botApprovalRepositoryFake({
      findOne: async () => Some(approval),
      saveTransition: async () => !options.loses,
    }),
  );
  const turns = watched(
    botTurnRepositoryFake({
      findOne: async () => Some(asked),
      requestCancel: async () => true,
    }),
  );
  const stream = watched(botStreamFake({ publish: async () => undefined }));
  const handler = new DecideBotApprovalCommandHandler(
    botLookupFake({ bot: async () => bot }),
    approvals,
    turns,
    stream,
    CALL_CLOCK,
  );
  const decide = (
    decision: BotApprovalDecision,
    note: string | null = null,
    credentialScopes: readonly Scope[] | null = null,
  ) =>
    handler.execute(
      new DecideBotApprovalCommand({
        scope,
        botId: bot.id,
        approvalId: approval.id,
        decision,
        note,
        deciderName: 'Ana',
        credentialScopes,
      }),
    );
  const effects = () => approvals.saveTransition.mock.calls[0][1] as BotApprovalEffects;
  const published = () =>
    vi.mocked(stream.publish).mock.calls.map(([, event]) => event as BotStreamEvent);
  return { bot, asked, approval, approvals, turns, stream, decide, effects, published };
}

describe('DecideBotApprovalCommandHandler', () => {
  it('approves and stages the call’s job in the same write, keeping the decider’s scopes', async () => {
    const { approval, approvals, decide, effects } = setup();
    await decide('approve', null, ['bots:write']);
    expect(approval).toMatchObject({
      status: 'approved',
      decidedAt: CALL_AT,
      decidedByUserId: scope.userId,
      decidedWithScopes: ['bots:write'],
      result: null,
    });
    expect(approvals.saveTransition).toHaveBeenCalledTimes(1);
    const { runCall, continuation, line } = effects();
    expect(runCall).toEqual({ by: 'Ana' });
    expect(line).toBeUndefined();
    expect(continuation?.turn.credentialScopes).toEqual(['bots:write']);
    expect(continuation?.opening.event).toMatchObject({ outcome: 'approved', stage: 'started' });
  });

  it('runs nothing on a no, and queues in the same write a turn told it was denied, with the note', async () => {
    const { bot, approval, decide, effects } = setup();
    await decide('deny', 'Use the staging host');
    expect(approval).toMatchObject({
      status: 'denied',
      note: 'Use the staging host',
      decidedAt: CALL_AT,
    });
    const { runCall, continuation } = effects();
    expect(runCall).toBeUndefined();
    expect(continuation?.turn).toMatchObject({
      status: 'queued',
      botId: bot.id,
      requestedByUserId: scope.userId,
      timeZone: 'Europe/Madrid',
      credentialScopes: null,
    });
    expect(continuation?.opening).toMatchObject({
      role: 'event',
      event: { kind: 'approval', outcome: 'denied', tool: 'sessions_start' },
      content:
        'Ana denied: Start Claude Code on build-02 in acme/xrp: Fix the test\nTheir note: Use the staging host',
    });
  });

  it('gives a denial’s turn only what both the asking turn and the decider may do', async () => {
    const { decide, effects } = setup({ askedWith: ['sessions:write', 'bots:write'] });
    await decide('deny', null, ['bots:write']);
    expect(effects().continuation?.turn.credentialScopes).toEqual(['bots:read', 'bots:write']);
  });

  it('refuses a decision that lost the write with BOTS_016, announcing nothing', async () => {
    const { stream, decide } = setup({ loses: true });
    await expect(decide('approve')).rejects.toMatchObject({ code: 'BOTS_016' });
    expect(stream.publish).not.toHaveBeenCalled();
  });

  it('refuses a card already decided with BOTS_016, writing nothing', async () => {
    const { approvals, decide } = setup({ decided: true });
    await expect(decide('deny')).rejects.toMatchObject({ code: 'BOTS_016' });
    expect(approvals.saveTransition).not.toHaveBeenCalled();
  });

  it('answers BOTS_015 for an approval that is not this bot’s', async () => {
    const { approvals, decide } = setup();
    approvals.findOne.mockResolvedValueOnce(None);
    await expect(decide('approve')).rejects.toMatchObject({ code: 'BOTS_015' });
  });

  it('leaves nothing standing for a yes to this call only', async () => {
    const { decide, effects } = setup();
    await decide('approve');
    expect(effects().standing).toBeUndefined();
  });

  it('sets the tool to Allow with an “Always allow”, written with the decision', async () => {
    const { approval, decide, effects } = setup();
    await decide('approve_always');
    expect(approval.reach).toBe('tool');
    const { permission, maxGrants } = effects().standing ?? {};
    expect(maxGrants).toBe(100);
    expect(permission?.getProps()).toMatchObject({
      botId: approval.botId,
      tool: 'sessions_start:host',
      decision: 'allow',
      subject: null,
      createdByUserId: scope.userId,
    });
  });

  it('grants the tool on the card’s subject with an “Always allow for …”', async () => {
    const { decide, effects } = setup();
    await decide('approve_for_subject');
    expect(effects().standing?.permission.getProps()).toMatchObject({
      tool: 'sessions_start:host',
      decision: 'allow',
      subject: { kind: 'project', key: 'p-1', label: 'XRP' },
    });
  });

  it('refuses a reach the card does not offer with BOTS_030, deciding nothing', async () => {
    const { approval, approvals, decide } = setup({ perCallOnly: true });
    await expect(decide('approve_always')).rejects.toMatchObject({
      code: 'BOTS_030',
    });
    expect(approval.status).toBe('pending');
    expect(approvals.saveTransition).not.toHaveBeenCalled();
  });

  it('stops on a no that stops: its line outside any turn, no turn back, and the running turn asked to stop', async () => {
    const { approval, asked, turns, decide, effects, published } = setup({ askingRuns: true });
    await decide('stop', 'Not now');
    expect(approval).toMatchObject({ status: 'denied', note: 'Not now' });
    const { line, continuation, runCall } = effects();
    expect(continuation).toBeUndefined();
    expect(runCall).toBeUndefined();
    expect(line).toMatchObject({
      turnId: null,
      role: 'event',
      event: { kind: 'approval', outcome: 'stopped', approvalId: approval.id },
    });
    expect(turns.requestCancel).toHaveBeenCalledWith(asked, CALL_AT);
    expect(published()).toEqual([
      { type: 'approval', approvalId: approval.id, status: 'denied' },
      expect.objectContaining({ type: 'approval_resolved', outcome: 'stopped' }),
      { type: 'message', turnId: null, messageId: line?.id },
    ]);
  });

  it('asks no turn to stop on a plain no: the bot carries on in the turn it is given', async () => {
    const { turns, decide, published } = setup({ askingRuns: true });
    await decide('deny');
    expect(turns.requestCancel).not.toHaveBeenCalled();
    expect(published().map((event) => event.type)).toEqual([
      'approval',
      'approval_resolved',
      'turn',
    ]);
  });

  it('tells every open chat the card closed, by id, with how and its line', async () => {
    const { approval, decide, published } = setup();
    await decide('approve_always');
    expect(approval.reach).toBe('tool');
    expect(published()).toContainEqual({
      type: 'approval_resolved',
      approvalId: approval.id,
      outcome: 'approved',
      tool: 'sessions_start',
      summary: approval.summary,
    });
  });

  it('refuses a decision the card does not offer with BOTS_030, deciding and announcing nothing', async () => {
    const { approval, approvals, stream, decide } = setup({ perCallOnly: true });
    await expect(decide('approve_for_subject')).rejects.toMatchObject({ code: 'BOTS_030' });
    expect(approval.status).toBe('pending');
    expect(approvals.saveTransition).not.toHaveBeenCalled();
    expect(stream.publish).not.toHaveBeenCalled();
  });
});
