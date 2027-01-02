import { Inject, Injectable } from '@nestjs/common';
import {
  HostShellBlockedError,
  type HostTurnChunk,
  type HostTurnStart,
  type HostTurnTools,
  HostTurnTransport,
  type ToolAnswer,
} from '@oppenheimer/backend-agents';
import { Duration } from '@oppenheimer/backend-core';
import { hostIdSchema } from '@oppenheimer/shared';
import {
  BOT_TURN_SYSTEM_PROMPT_MAX_CHARS,
  type BotToolCallMessage,
  type BotToolResultMessage,
} from '@oppenheimer/shared/protocol';
import type { LinkRegistryPort, RunnerLink } from '../../links/application/link-registry.port';
import type {
  LinkStream,
  LinkStreamFrame,
  LinkStreamsPort,
} from '../../links/application/link-streams.port';
import { LINK_REGISTRY, LINK_STREAMS } from '../../links/links.di-tokens';
import { promptText } from '../domain/tools/bot-prompt-text.policy';
import { BOT_HOST_TURN_SECONDS, BotTurnLinkMapper } from './bot-turn-link.mapper';

/** Past the run's own limit, how long its end may take to arrive before the turn is given up. */
export const BOT_HOST_TURN_GRACE_MS = 30_000;

/** How long a turn on a host is waited for, on the monotonic clock. */
const TURN_WAIT_MS =
  Duration.seconds(BOT_HOST_TURN_SECONDS).toMilliseconds() + BOT_HOST_TURN_GRACE_MS;

/** The runner's code for a host whose exec mode is not `full`, which a bot's turn needs (`protocol/bot-turn.ts`). */
const SHELL_BLOCKED = 'BOTTURN_001';

/** How often a waiting turn checks that the link it was sent on is still the host's. */
export const BOT_HOST_TURN_LINK_CHECK_MS = 5_000;

/**
 * The turn cannot run on the bot's host, or could not end there. It never reaches a
 * response: the engine makes its message, written for the person, the turn's failure.
 */
class HostTurnRefusedError extends Error {}

/**
 * `HostTurnTransport` over the runner link: `bot.turn` with a fresh
 * `commandId`, then the `bot.turn.output` batches and the `bot.turn.ended`
 * (or the `command.failed`) that name it, through `LinkStreamsPort`. Aborting
 * sends `bot.turn.stop`; the runner kills the run and still sends its end.
 * Sent only to a runner whose hello named `bot.turn`.
 */
@Injectable()
export class RelayBotTurnAdapter extends HostTurnTransport {
  constructor(
    @Inject(LINK_REGISTRY)
    private readonly links: LinkRegistryPort,
    @Inject(LINK_STREAMS)
    private readonly streams: LinkStreamsPort,
  ) {
    super();
  }

  async *start(start: HostTurnStart, signal: AbortSignal): AsyncGenerator<HostTurnChunk> {
    const host = hostIdSchema.safeParse(start.hostId);
    const link = host.success ? this.links.find(host.data) : undefined;
    if (!host.success || !link) throw new HostTurnRefusedError('The bot’s home host is offline.');
    if (!link.capabilities.includes('bot.turn')) {
      throw new HostTurnRefusedError(
        'The bot’s home host runs a runner too old to run its turns: update it.',
      );
    }
    // A runner that cannot keep a guest out of the home would run them in it, with a shell.
    if (start.guest && !link.capabilities.includes('bot.guests')) {
      throw new HostTurnRefusedError(
        'The bot’s home host runs a runner too old to answer contacts on it: update it.',
      );
    }
    // A runner that does not know a subscription's token would send it as an API key, refused.
    if (start.credential.subscription && !link.capabilities.includes('bot.subscription')) {
      throw new HostTurnRefusedError(
        'The bot’s home host runs a runner too old to use a Claude subscription: update it.',
      );
    }
    if (start.files && !link.capabilities.includes('bot.home')) {
      throw new HostTurnRefusedError(
        'The bot’s home host runs a runner too old to keep its home: update it.',
      );
    }
    // A runner that cannot hand the run its tools still runs the turn, without them.
    const tools = link.capabilities.includes('bot.tools') ? start.tools : undefined;
    if (start.systemPrompt.length > BOT_TURN_SYSTEM_PROMPT_MAX_CHARS) {
      throw new HostTurnRefusedError('The bot’s instructions are too long to send to its host.');
    }
    const message = BotTurnLinkMapper.toTurnMessage({ ...start, tools });
    if (!message)
      throw new HostTurnRefusedError('The bot’s instructions are too long to send to its host.');
    // Open before sending, so a frame faster than this line cannot be missed.
    const stream = this.streams.open(host.data, message.commandId);
    const stop = () => link.send({ type: 'bot.turn.stop', commandId: message.commandId });
    // Tool calls answer on their own; the stream's end, however it ends, stops them.
    const calls = new AbortController();
    const callSignal = AbortSignal.any([signal, calls.signal]);
    let sent = false;
    let settled = false;
    try {
      if (!link.send(message)) throw new HostTurnRefusedError('The bot’s home host went offline.');
      sent = true;
      signal.addEventListener('abort', stop, { once: true });
      const sentAt = performance.now();
      for (;;) {
        const frame = await this.nextFrame(stream, link, sentAt);
        if (frame.type === 'command.failed') {
          settled = true;
          const why = frame.detail ?? `The host refused the turn (${frame.code}).`;
          throw frame.code === SHELL_BLOCKED
            ? new HostShellBlockedError(why)
            : new HostTurnRefusedError(why);
        }
        if (frame.type === 'bot.turn.ended') {
          settled = true;
          yield {
            type: 'ended',
            exitCode: frame.exitCode,
            stopped: frame.stopped,
            timedOut: frame.timedOut,
            stderr: frame.stderr,
          };
          return;
        }
        if (frame.type === 'bot.tool.list') {
          link.send(BotTurnLinkMapper.toToolsListed(frame.commandId, frame.requestId, tools));
          continue;
        }
        if (frame.type === 'bot.tool.call') {
          // Not awaited: a call that waits on a session must not hold up the stream.
          void answerToolCall(frame, tools, callSignal).then((answer) => {
            if (!calls.signal.aborted) link.send(answer);
          });
          continue;
        }
        for (const line of frame.lines) yield { type: 'line', line };
      }
    } finally {
      calls.abort();
      signal.removeEventListener('abort', stop);
      stream.close();
      // Given up before its end (a fault here, a deadline, the reader gone):
      // the run would hold the host's shell, and refuse the bot's next turns,
      // until its own limit.
      if (sent && !settled && this.links.find(link.hostId) === link) stop();
    }
  }

  /**
   * The stream's next frame, checking every few seconds that the link it
   * was sent on still holds the host: a link that dropped or was replaced
   * will never deliver the rest.
   */
  private async nextFrame(
    stream: LinkStream,
    link: RunnerLink,
    sentAt: number,
  ): Promise<LinkStreamFrame> {
    const next = stream.next();
    for (;;) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const tick = new Promise<'tick'>((resolve) => {
        timer = setTimeout(() => resolve('tick'), BOT_HOST_TURN_LINK_CHECK_MS);
        timer.unref?.();
      });
      const frame = await Promise.race([next, tick]);
      clearTimeout(timer);
      if (frame === null)
        throw new HostTurnRefusedError('The host stopped answering before the turn ended.');
      if (frame !== 'tick') return frame;
      if (this.links.find(link.hostId) !== link) {
        throw new HostTurnRefusedError('The link to the bot’s home host dropped during the turn.');
      }
      if (performance.now() - sentAt > TURN_WAIT_MS)
        throw new HostTurnRefusedError('The host never said the turn ended.');
    }
  }
}

/** Runs the host's call; its answer is shaped by `BotTurnLinkMapper.toToolResult`. */
export async function answerToolCall(
  call: BotToolCallMessage,
  tools: HostTurnTools | undefined,
  signal: AbortSignal,
): Promise<BotToolResultMessage> {
  const answer = (text: string, isError: boolean, from?: Omit<ToolAnswer, 'text' | 'isError'>) =>
    BotTurnLinkMapper.toToolResult(call, { text, isError, images: [], steered: '', ...from });
  if (!tools) return answer(promptText('core/tools-host-turn.no-tools'), true);
  let input: unknown;
  try {
    input = JSON.parse(call.arguments || '{}');
  } catch {
    return answer(promptText('core/tools-host-turn.arguments-not-json'), true);
  }
  try {
    const result = await tools.call(call.name, input, call.toolUseId, signal);
    return BotTurnLinkMapper.toToolResult(call, result);
  } catch (error) {
    return answer(error instanceof Error ? error.message : 'The tool failed.', true);
  }
}
