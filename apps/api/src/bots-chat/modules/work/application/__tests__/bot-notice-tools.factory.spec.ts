/**
 * `notify`. What breaks this: a notice stored under the bot's last id, so the
 * Inbox's mark on the last one hides the next; an empty or over-long line
 * reaching the store; a notice written without the event that tells the Inbox;
 * the tool asking for a yes the person was never meant to give; a turn that
 * spams the Inbox. The upsert itself is the integration suite's.
 */

import { emptyScope } from '@oppenheimer/backend-authz';
import { BOT_NOTICE_TEXT_MAX } from '@oppenheimer/shared';
import { testId } from '../../../../../__tests__/ids.spec-support';
import { CALL_CLOCK } from '../../../../__tests__/call-clock.spec-support';
import type { BotApprovalRequesterPort } from '../../../../application/approvals/bot-approval-requester.port';
import type { BotToolContext } from '../../../../application/tools/bot-tool.factory';
import { NO_PERMISSIONS } from '../../../../domain/approvals/bot-tool-permission.policy';
import { BotTurnBudget } from '../../../../domain/turns/bot-turn-budget.policy';
import { botUrgentNoticeResolverFake } from '../../__tests__/work-collaborators.spec-support';
import { botNoticeRepositoryFake } from '../../__tests__/work-ports.spec-support';
import type { BotNoticeRepositoryPort } from '../../database/bot-notice.repository.port';
import { BotNoticeChangedDomainEvent } from '../../domain/events/bot-notice-changed.domain-event';
import type { BotNoticeEntity } from '../../domain/notices/bot-notice.entity';
import { BOT_NOTICES_PER_TURN } from '../../domain/notices/bot-notice.policy';
import { BotNoticeToolsFactory } from '../notices/bot-notice-tools.factory';
import type { BotUrgentNoticeOutcome } from '../notices/bot-urgent-notice.resolver';

function setup(urgentOutcome: BotUrgentNoticeOutcome = { kind: 'off' }) {
  const stored: BotNoticeEntity[] = [];
  const notices: Pick<BotNoticeRepositoryPort, 'put'> = {
    put: vi.fn(async (notice: BotNoticeEntity) => {
      stored.push(notice);
    }),
  };
  const approvals = { request: vi.fn<BotApprovalRequesterPort['request']>() };
  const urgent = { send: vi.fn(async () => urgentOutcome) };
  const factory = new BotNoticeToolsFactory(
    botNoticeRepositoryFake(notices),
    botUrgentNoticeResolverFake(urgent),
  );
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
    approvals,
    budget: new BotTurnBudget(),
    clock: CALL_CLOCK,
    credentialScopes: null,
  };
  const [notify] = factory.definitions();
  const bound = notify.bind(context);
  const call = (input: unknown) => bound.run(input, { signal: new AbortController().signal });
  return { notices, stored, approvals, notify, call, urgent };
}

describe('BotNoticeToolsFactory', () => {
  // What breaks this: an urgent line kept from the channel the owner chose, an
  // ordinary one pushed to their phone, or the bot told it reached them when
  // the channel did not take it.
  it('sends an urgent line to the chosen channel too, and says where it went or why not', async () => {
    const sent = setup({ kind: 'sent', channel: 'telegram' });
    const urgent = await sent.call({ text: 'The deploy is down.', urgent: true });
    expect(sent.urgent.send).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'owner-1' }),
      'bot-1',
      'The deploy is down.',
    );
    expect(sent.stored).toHaveLength(1);
    expect(urgent.content).toContain('on Telegram');

    const plain = setup({ kind: 'sent', channel: 'telegram' });
    await plain.call({ text: 'Release notes are up.' });
    expect(plain.urgent.send).not.toHaveBeenCalled();

    const unreachable = setup({ kind: 'unreachable', channel: 'whatsapp' });
    const missed = await unreachable.call({ text: 'The deploy is down.', urgent: true });
    expect(missed.isError).toBe(false);
    expect(missed.content).toContain('went nowhere else');
    expect(missed.content).toContain('WhatsApp');
  });

  it("stores the bot's line, trimmed, and announces it to the workspace", async () => {
    const { stored, call } = setup();
    const result = await call({ text: '  Release 1.4 is out; the changelog is in #42.  ' });

    expect(result.isError).toBe(false);
    expect(result.content).toContain("in the person's Inbox");
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      organizationId: 'org-1',
      botId: 'bot-1',
      text: 'Release 1.4 is out; the changelog is in #42.',
    });
    const events = stored[0].domainEvents;
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(BotNoticeChangedDomainEvent);
    expect(events[0]).toMatchObject({ aggregateId: stored[0].id, botId: 'bot-1' });
  });

  // The regression: a notice that kept the last one's id, so a mark on it hid the next.
  it('gives each notice an id of its own, so the next replaces the last under a new key', async () => {
    const { stored, call } = setup();
    await call({ text: 'Tests pass.' });
    await call({ text: 'Deployed to staging.' });
    expect(stored.map((notice) => notice.text)).toEqual(['Tests pass.', 'Deployed to staging.']);
    expect(stored[0].id).not.toBe(stored[1].id);
  });

  it('refuses an empty or over-long line and stores nothing', async () => {
    const { notices, call } = setup();
    for (const text of ['', '   ', 'x'.repeat(BOT_NOTICE_TEXT_MAX + 1)]) {
      const result = await call({ text });
      expect(result.isError).toBe(true);
      expect(result.content).toContain('Invalid input');
    }
    expect(notices.put).not.toHaveBeenCalled();
  });

  it(`sends at most ${BOT_NOTICES_PER_TURN} notices a turn`, async () => {
    const { notices, call } = setup();
    for (let sent = 0; sent < BOT_NOTICES_PER_TURN; sent += 1) {
      expect((await call({ text: `Line ${sent}` })).isError).toBe(false);
    }
    const refused = await call({ text: 'One more' });
    expect(refused.isError).toBe(true);
    expect(refused.content).toContain('Not sent');
    expect(notices.put).toHaveBeenCalledTimes(BOT_NOTICES_PER_TURN);
  });

  it('never asks the owner first, and is offered on turns nobody is waiting on', async () => {
    const { notify, approvals, call } = setup();
    expect(notify.traits.asks).toBe(false);
    expect(notify.attendedOnly).toBe(false);
    await call({ text: 'Done.' });
    expect(approvals.request).not.toHaveBeenCalled();
  });

  // What breaks this: a person who wrote to the bot answered by silence.
  it('offers nothing_to_report only on turns nobody is waiting on', () => {
    const quiet = new BotNoticeToolsFactory(
      botNoticeRepositoryFake(),
      botUrgentNoticeResolverFake(),
    )
      .definitions()
      .find((definition) => definition.name === 'nothing_to_report');
    expect(quiet?.notOn).toEqual([
      'message',
      'approval',
      'question',
      'telegram',
      'whatsapp',
      'slack',
    ]);
  });
});
