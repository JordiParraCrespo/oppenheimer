import type { BotId, HostId } from '@oppenheimer/shared';
import { testId } from '../../../../__tests__/ids.spec-support';

/**
 * The wake of a job a bot started on its host: one background turn, keyed by
 * the job, in the conversation and with the scopes and zone of the turn that
 * started it, and nothing for a host that is not the bot's home, a turn of
 * another bot or a bot whose owner left.
 */

import { emptyScope } from '@oppenheimer/backend-authz';
import type { BotJobEndedMessage } from '@oppenheimer/shared/protocol';
import { None, Some } from 'oxide.ts';
import { watchUnexpectedCalls } from '../../../../__tests__/port-fake.spec-support';
import { botRepositoryFake } from '../../../../bots/__tests__/bots-ports.spec-support';
import { storedBot } from '../../../../bots/__tests__/stored-bot.spec-support';
import type { BotHomeReader } from '../../../../bots/database/bot.repository.port';
import {
  botStreamFake,
  botTurnRepositoryFake,
} from '../../../__tests__/bot-chat-ports.spec-support';
import { botOwnerScopeResolverFake } from '../../../__tests__/bots-chat-collaborators.spec-support';
import type { BotOwnerScopeResolver } from '../../../application/turns/bot-owner-scope.resolver';
import { BotTurnEntity } from '../../../domain/turns/bot-turn.entity';
import { WakeOnJobEndCommand } from '../wake-on-job-end.command';
import { WakeOnJobEndCommandHandler } from '../wake-on-job-end.command-handler';

const watched = watchUnexpectedCalls();

const ENDED: BotJobEndedMessage = {
  type: 'bot.job.ended',
  bot: testId('11111111-1111-4111-8111-111111111111'),
  turn: '22222222-2222-4222-8222-222222222222',
  job: {
    id: 'j0123456789ab',
    name: 'weekly-report',
    command: 'python3 bin/report.py',
    state: 'failed',
    exitCode: 2,
    durationMs: 134_000,
    reason: '',
    published: [],
    logTail: 'Traceback: KeyError: week',
  },
};

/** The turn that started the job, of `botId`. */
function startedBy(botId: BotId): BotTurnEntity {
  return BotTurnEntity.queue({
    organizationId: testId('org-1'),
    botId,
    conversationId: 'conv-7',
    requestedByUserId: testId('owner-1'),
    provider: 'anthropic',
    model: 'claude-sonnet-5-5',
    effort: null,
    credentialScopes: ['bots:write', 'sessions:read'],
    timeZone: 'Europe/Madrid',
  });
}

const HOST = testId<HostId>('host-1');

function setup(options: {
  /** The host whose job ended; the bot's home when absent. */
  host?: HostId;
  startedBy?: { botId: BotId } | null;
  member?: boolean;
  queued?: 'staged' | 'existing';
  ended?: BotJobEndedMessage;
}) {
  const bots = {
    findForHomeHost: vi.fn<BotHomeReader['findForHomeHost']>(async (hostId, botId) =>
      hostId === HOST && botId === ENDED.bot ? Some(storedBot({ id: ENDED.bot })) : None,
    ),
  };
  const turns = watched(
    botTurnRepositoryFake({
      findForRun: async () =>
        options.startedBy === null ? None : Some(startedBy(options.startedBy?.botId ?? ENDED.bot)),
      enqueueOnce: async (turn) => ({ outcome: options.queued ?? 'staged', turnId: turn.id }),
    }),
  );
  const stream = watched(botStreamFake({ publish: async () => undefined }));
  const owners = {
    resolve: vi.fn<BotOwnerScopeResolver['resolve']>(async () =>
      options.member === false ? null : emptyScope(testId('owner-1'), testId('org-1')),
    ),
  };
  const handler = new WakeOnJobEndCommandHandler(
    botRepositoryFake(bots),
    turns,
    stream,
    botOwnerScopeResolverFake(owners),
  );
  const run = () =>
    handler.execute(
      new WakeOnJobEndCommand({ hostId: options.host ?? HOST, ended: options.ended ?? ENDED }),
    );
  return { bots, turns, stream, run };
}

describe('WakeOnJobEndCommandHandler', () => {
  // What breaks this: a job that ends after its turn and the bot never hears
  // of it, or hears in a new conversation, or with wider scopes than the
  // turn that started it.
  it('queues one background turn keyed by the job, in the conversation and reach of the turn that started it', async () => {
    const { bots, turns, stream, run } = setup({});
    await run();
    expect(bots.findForHomeHost).toHaveBeenCalledWith('host-1', ENDED.bot);
    expect(turns.enqueueOnce).toHaveBeenCalledTimes(1);
    const [turn, opening] = turns.enqueueOnce.mock.calls[0];
    expect(turn).toMatchObject({
      lane: 'background',
      sourceKey: 'job:j0123456789ab',
      conversationId: 'conv-7',
      requestedByUserId: 'owner-1',
      credentialScopes: ['bots:write', 'sessions:read'],
      timeZone: 'Europe/Madrid',
    });
    expect(opening.conversationId).toBe('conv-7');
    expect(opening.event).toMatchObject({
      kind: 'job',
      jobId: 'j0123456789ab',
      state: 'failed',
      exitCode: 2,
    });
    expect(opening.content).toContain('weekly-report');
    expect(opening.content).toContain('exit code 2');
    expect(opening.content).toContain('Traceback: KeyError: week');
    expect(stream.publish).toHaveBeenCalledWith(ENDED.bot, {
      type: 'turn',
      turnId: turn.id,
      status: 'queued',
    });
  });

  // What breaks this: the runner sends the end again after a reconnect and
  // the bot is woken twice for one job.
  it('publishes nothing when the end comes again and its turn is already queued', async () => {
    const { stream, run } = setup({ queued: 'existing' });
    await run();
    expect(stream.publish).not.toHaveBeenCalled();
  });

  // What breaks this: any paired host waking any bot in the workspace, or a
  // job naming another bot's turn to borrow its conversation and scopes.
  it('wakes nothing for a host that is not the bot’s home, a turn of another bot, or no turn', async () => {
    for (const options of [
      { host: testId<HostId>('host-2') },
      { ended: { ...ENDED, bot: testId<BotId>('other-bot') } },
      { startedBy: null },
      { startedBy: { botId: testId<BotId>('other-bot') } },
      { ended: { ...ENDED, turn: null } },
      { member: false },
    ]) {
      const { turns, run } = setup(options);
      await run();
      expect(turns.enqueueOnce).not.toHaveBeenCalled();
    }
  });
});
