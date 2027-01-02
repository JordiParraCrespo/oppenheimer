import { randomUUID } from 'node:crypto';
import { newId } from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId, UserId } from '@oppenheimer/shared';
import { botChannelReplyResolverFake } from '../../__tests__/bots-chat-collaborators.spec-support';
import { whatsappContactTurn, whatsappTurn } from '../../domain/channels/bot-whatsapp-turn.policy';
import { BotTurnEntity } from '../../domain/turns/bot-turn.entity';
import { BotChannelAsItGoesFactory } from '../channels/bot-channel-as-it-goes.factory';
import { type TranscriptWrite, TurnTranscript } from '../turns/turn-transcript.policy';

/**
 * The owner's message on a channel hears from the bot as it works: what the
 * bot wrote goes to the chat once its next tool calls begin ("On it,
 * checking your sessions"), before the work rather than after it, once per
 * message of the person's: one acknowledgement, then the outcome, not a log
 * of the work. A console turn's and a contact's words
 * stay where they are; a send that does not go is owed to the next and never
 * fails the turn.
 */
const ids = {
  organizationId: newId<OrganizationId>(),
  botId: newId<BotId>(),
  userId: newId<UserId>(),
};
const engine = { provider: 'anthropic' as const, model: 'claude-opus', effort: null };

function owners(): BotTurnEntity {
  return whatsappTurn(
    {
      organizationId: ids.organizationId,
      botId: ids.botId,
      requestedByUserId: ids.userId,
      ...engine,
    },
    {
      conversationId: randomUUID(),
      whatsappAccountId: randomUUID(),
      messageRowId: randomUUID(),
      text: 'Can you check my active sessions?',
      voiceNote: false,
    },
  ).turn;
}

async function setup(turn: BotTurnEntity) {
  const stored: TranscriptWrite[] = [];
  const channel = {
    send: vi.fn().mockResolvedValue(1),
    started: vi.fn().mockResolvedValue(undefined),
  };
  const write = await new BotChannelAsItGoesFactory(botChannelReplyResolverFake(channel)).wrap(
    turn,
    async (each) => {
      stored.push(each);
    },
  );
  const transcript = new TurnTranscript(turn);
  const run = async (events: Parameters<TurnTranscript['apply']>[0][]) => {
    for (const each of events.flatMap((event) => transcript.apply(event))) await write(each);
  };
  return { channel, run, stored };
}

const ack = { type: 'text.done', text: 'On it, checking your sessions.' } as const;
const call = (callId: string) =>
  ({ type: 'tool.started', callId, name: 'sessions_list', input: {} }) as const;
const done = (callId: string) =>
  ({ type: 'tool.finished', callId, name: 'sessions_list', output: '3', isError: false }) as const;

describe('BotChannelAsItGoesFactory', () => {
  // Breaks if the acknowledgement waits for the work to end (the two silent
  // minutes this was built to remove), goes out before the bot moves on, or
  // goes out twice.
  it('sends the owner’s chat what the bot wrote once its tool calls begin, once, after storing it', async () => {
    const turn = owners();
    const { channel, run, stored } = await setup(turn);
    await run([ack]);
    expect(channel.send).not.toHaveBeenCalled();

    await run([call('c1'), call('c2'), done('c1')]);
    expect(channel.send).toHaveBeenCalledTimes(1);
    expect(channel.send).toHaveBeenCalledWith(turn, 'On it, checking your sessions.', undefined);
    expect(stored.length).toBeGreaterThan(1);
  });

  // Breaks if the owner's Slack message never shows the bot is on it, or a
  // message folded into a running turn (whose run never starts) gets marked.
  it('shows the chat the turn is being worked on as its run starts, and only then', async () => {
    const turn = owners();
    const { channel } = await setup(turn);
    expect(channel.started).toHaveBeenCalledExactlyOnceWith(turn);
  });

  // Breaks if a console turn's words reach a channel.
  it('hands a console turn’s writer back as it is', async () => {
    const turn = BotTurnEntity.queue({
      organizationId: ids.organizationId,
      botId: ids.botId,
      requestedByUserId: ids.userId,
      ...engine,
    });
    const write = vi.fn();
    await expect(
      new BotChannelAsItGoesFactory(botChannelReplyResolverFake()).wrap(turn, write),
    ).resolves.toBe(write);
  });

  // Breaks if a channel that is down ends the work the person asked for, or
  // if words that did not go are dropped rather than sent with the next.
  it('goes on when a send fails, and sends those words with the next run of calls', async () => {
    const { channel, run } = await setup(owners());
    channel.send.mockRejectedValueOnce(new Error('runner offline')).mockResolvedValueOnce(0);
    await expect(run([ack, call('c1'), done('c1')])).resolves.toBeUndefined();
    await run([{ type: 'text.done', text: 'Two found so far.' }, call('c2'), done('c2')]);
    await run([call('c3')]);

    expect(channel.send.mock.calls.map(([, text]) => text)).toEqual([
      'On it, checking your sessions.',
      'On it, checking your sessions.\n\nTwo found so far.',
    ]);
  });

  // Breaks if every step the bot narrates between calls reaches the phone (a
  // running log in place of one acknowledgement and the result).
  it('acknowledges once: what the bot writes between later calls stays in the console', async () => {
    const { channel, run } = await setup(owners());
    await run([ack, call('c1'), done('c1')]);
    await run([{ type: 'text.done', text: 'Two found, reading their logs.' }, call('c2')]);
    await run([done('c2'), { type: 'text.done', text: 'Checking the PRs now.' }, call('c3')]);

    expect(channel.send.mock.calls.map(([, text]) => text)).toEqual([
      'On it, checking your sessions.',
    ]);
  });

  // Breaks if a message the person sent mid-work is never answered before the
  // work ends, now that later lines stay in the console.
  it('sends one line again after a message the person steered in', async () => {
    const { channel, run } = await setup(owners());
    await run([ack, call('c1')]);
    await run([
      done('c1'),
      {
        type: 'steered',
        callId: 'c1',
        steers: [{ id: randomUUID(), text: 'Is the deploy one of them?' }],
      },
      { type: 'text.done', text: 'Yes, the deploy is one of them.' },
      call('c2'),
      done('c2'),
      { type: 'text.done', text: 'Still reading.' },
      call('c3'),
    ]);

    expect(channel.send.mock.calls.map(([, text]) => text)).toEqual([
      'On it, checking your sessions.',
      'Yes, the deploy is one of them.',
    ]);
  });

  // Breaks if a model call retried after storing its line sends the
  // acknowledgement twice in one message.
  it('sends a line the turn stored twice only once', async () => {
    const { channel, run } = await setup(owners());
    await run([ack, { type: 'retrying', reason: 'unavailable', delayMs: null }, ack, call('c1')]);
    expect(channel.send.mock.calls.map(([, text]) => text)).toEqual([
      'On it, checking your sessions.',
    ]);
  });

  // Breaks if the mark a correction opens with reaches the phone.
  it('never sends the [replaces] mark', async () => {
    const { channel, run } = await setup(owners());
    await run([{ type: 'text.done', text: '[replaces] South entrance, rechecking.' }, call('c1')]);
    expect(channel.send).toHaveBeenCalledWith(
      expect.anything(),
      'South entrance, rechecking.',
      undefined,
    );
  });

  // Breaks if a contact's turn, which a whole group may read, sends what it
  // wrote on its way to the answer.
  it('hands a contact turn’s writer back as it is', async () => {
    const { turn } = whatsappContactTurn(
      {
        organizationId: ids.organizationId,
        botId: ids.botId,
        requestedByUserId: ids.userId,
        ...engine,
      },
      {
        conversationId: randomUUID(),
        whatsappAccountId: randomUUID(),
        messageRowId: randomUUID(),
        chatKind: 'group',
        chatName: 'Friends',
        senderName: 'Alex',
        sender: '+34600900111',
        text: 'Nova, what time is it in Tokyo?',
      },
    );
    const write = vi.fn();
    await expect(
      new BotChannelAsItGoesFactory(botChannelReplyResolverFake()).wrap(turn, write),
    ).resolves.toBe(write);
  });
});
