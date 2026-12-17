import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  type HostTurnChunk,
  type HostTurnStart,
  type HostTurnTools,
  HostTurnTransport,
} from '@oppenheimer/backend-agents';
import {
  BOT_TOOL_DESCRIPTION_MAX_CHARS,
  BOT_TOOL_JSON_MAX_CHARS,
  BOT_TOOL_RESULT_IMAGE_MAX_CHARS,
  BOT_TOOL_RESULT_IMAGES_MAX,
  BOT_TOOL_RESULT_MAX_CHARS,
  BOT_TOOLS_MAX,
  BOT_TURN_MAX_SECONDS,
  BOT_TURN_MESSAGE_MAX_CHARS,
  BOT_TURN_OUTPUT_LINE_MAX_CHARS,
  BOT_TURN_SYSTEM_PROMPT_MAX_CHARS,
  type BotToolCallMessage,
  type BotToolListedMessage,
  type BotToolResultMessage,
  type BotTurnMessage,
  LINK_MAX_FRAME_BYTES,
} from '@oppenheimer/shared/protocol';
import type { LinkRegistryPort, RunnerLink } from '../application/link-registry.port';
import type {
  LinkStream,
  LinkStreamFrame,
  LinkStreamsPort,
} from '../application/link-streams.port';
import { LINK_REGISTRY, LINK_STREAMS } from '../links.di-tokens';

/** How long the host may run a turn: the protocol's ceiling. */
export const BOT_HOST_TURN_SECONDS = BOT_TURN_MAX_SECONDS;

/** Past the run's own limit, how long its end may take to arrive before the turn is given up. */
export const BOT_HOST_TURN_GRACE_MS = 30_000;

/** How often a waiting turn checks that the link it was sent on is still the host's. */
export const BOT_HOST_TURN_LINK_CHECK_MS = 5_000;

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
    const link = this.links.find(start.hostId);
    if (!link) throw new Error('The bot’s home host is offline.');
    if (!link.capabilities.includes('bot.turn')) {
      throw new Error('The bot’s home host runs a runner too old to run its turns: update it.');
    }
    if (start.files && !link.capabilities.includes('bot.home')) {
      throw new Error('The bot’s home host runs a runner too old to keep its home: update it.');
    }
    // A runner that cannot hand the run its tools still runs the turn, without them.
    const tools = link.capabilities.includes('bot.tools') ? start.tools : undefined;
    if (start.systemPrompt.length > BOT_TURN_SYSTEM_PROMPT_MAX_CHARS) {
      throw new Error('The bot’s instructions are too long to send to its host.');
    }
    const message = botTurnMessage({ ...start, tools });
    if (!message) throw new Error('The bot’s instructions are too long to send to its host.');
    // Open before sending, so a frame faster than this line cannot be missed.
    const stream = this.streams.open(start.hostId, message.commandId);
    const stop = () => link.send({ type: 'bot.turn.stop', commandId: message.commandId });
    // Tool calls answer on their own; the stream's end, however it ends, stops them.
    const calls = new AbortController();
    const callSignal = AbortSignal.any([signal, calls.signal]);
    let sent = false;
    let settled = false;
    try {
      if (!link.send(message)) throw new Error('The bot’s home host went offline.');
      sent = true;
      signal.addEventListener('abort', stop, { once: true });
      const deadline = Date.now() + BOT_HOST_TURN_SECONDS * 1000 + BOT_HOST_TURN_GRACE_MS;
      for (;;) {
        const frame = await this.nextFrame(stream, link, deadline);
        if (frame.type === 'command.failed') {
          settled = true;
          throw new Error(frame.detail ?? `The host refused the turn (${frame.code}).`);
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
          link.send(toolsListed(frame.commandId, frame.requestId, tools));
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
    deadline: number,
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
      if (frame === null) throw new Error('The host stopped answering before the turn ended.');
      if (frame !== 'tick') return frame;
      if (this.links.find(link.hostId) !== link) {
        throw new Error('The link to the bot’s home host dropped during the turn.');
      }
      if (Date.now() > deadline) throw new Error('The host never said the turn ended.');
    }
  }
}

/**
 * The link message for a run, inside the link's frame, which the runner
 * closes the whole link past. A message past the protocol's ceiling, or one
 * that with the rest would not fit the frame, keeps its end, where the
 * person's words are, and drops the oldest of the transcript before them.
 * Null when the rest alone does not fit.
 */
export function botTurnMessage(start: HostTurnStart): BotTurnMessage | null {
  const commandId = randomUUID();
  const text = tailWithin(start.message, BOT_TURN_MESSAGE_MAX_CHARS);
  const fits = (units: number) => {
    const message = turnMessage(start, commandId, tailWithin(text, units));
    return Buffer.byteLength(JSON.stringify(message)) <= LINK_MAX_FRAME_BYTES ? message : null;
  };
  const whole = fits(text.length);
  if (whole) return whole;
  // The longest tail that fits: a unit can take one byte or six once escaped.
  let [low, high] = [0, text.length];
  if (!fits(low)) return null;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (fits(mid)) low = mid;
    else high = mid - 1;
  }
  return fits(low);
}

function turnMessage(start: HostTurnStart, commandId: string, message: string): BotTurnMessage {
  return {
    type: 'bot.turn',
    commandId,
    home: start.home,
    ...(start.conversation ? { conversation: start.conversation } : {}),
    message,
    ...(start.systemPrompt ? { systemPrompt: start.systemPrompt } : {}),
    model: start.model,
    ...(start.effort ? { effort: start.effort } : {}),
    credential: {
      apiKey: start.credential.apiKey,
      ...(start.credential.baseUrl ? { baseUrl: start.credential.baseUrl } : {}),
      bearer: start.credential.bearer,
    },
    maxSeconds: BOT_HOST_TURN_SECONDS,
    ...(start.tools ? { tools: true } : {}),
    ...(start.files
      ? {
          turnId: start.files.turnId,
          bot: start.files.bot,
          manual: start.files.manual,
          userFile: start.files.userFile,
          seed: start.files.seed,
        }
      : {}),
  };
}

/**
 * The end of `text` that fits `max` UTF-16 units (what the protocol's schema
 * counts), cut between code points so no surrogate pair is split.
 */
function tailWithin(text: string, max: number): string {
  if (text.length <= max) return text;
  if (max === 0) return '';
  let start = text.length - max;
  const unit = text.charCodeAt(start);
  // A low surrogate whose high half was cut off starts one later.
  if (unit >= 0xdc00 && unit <= 0xdfff) start += 1;
  return text.slice(start);
}

/**
 * The turn's tools as the host lists them, inside one link frame: a tool
 * whose schema is past the protocol's ceiling is left out, and a list that
 * would not fit has the descriptions of the tools that may wait behind the
 * tool search cut until it does.
 */
export function toolsListed(
  commandId: string,
  requestId: string,
  tools: HostTurnTools | undefined,
): BotToolListedMessage {
  const entries = (tools?.list ?? [])
    .map((tool) => ({
      name: tool.name,
      description: Array.from(tool.description).slice(0, BOT_TOOL_DESCRIPTION_MAX_CHARS).join(''),
      inputSchema: JSON.stringify(tool.inputSchema),
      ...(tool.readOnly ? { readOnly: true } : {}),
      ...(tool.alwaysLoad ? { alwaysLoad: true } : {}),
    }))
    .filter((tool) => tool.inputSchema.length <= BOT_TOOL_JSON_MAX_CHARS)
    .slice(0, BOT_TOOLS_MAX);
  const message = (list: typeof entries): BotToolListedMessage => ({
    type: 'bot.tool.listed',
    commandId,
    requestId,
    tools: list,
  });
  for (const cut of [Number.POSITIVE_INFINITY, 1_000, 300, 0]) {
    const listed = message(
      entries.map((tool) =>
        tool.alwaysLoad || cut === Number.POSITIVE_INFINITY
          ? tool
          : { ...tool, description: Array.from(tool.description).slice(0, cut).join('') },
      ),
    );
    if (Buffer.byteLength(JSON.stringify(listed)) <= LINK_MAX_FRAME_BYTES) return listed;
  }
  return message(entries.filter((tool) => tool.alwaysLoad));
}

/**
 * Runs the host's call and answers it inside one link frame: its text cut to
 * the protocol's ceiling, and images that would not fit left out, saying so.
 */
export async function answerToolCall(
  call: BotToolCallMessage,
  tools: HostTurnTools | undefined,
  signal: AbortSignal,
): Promise<BotToolResultMessage> {
  const answer = (text: string, isError: boolean, images: BotToolResultMessage['images'] = []) =>
    fitResult({
      type: 'bot.tool.result',
      commandId: call.commandId,
      requestId: call.requestId,
      text,
      ...(images.length > 0 ? { images } : {}),
      isError,
    });
  if (!tools) return answer('This turn has no Oppenheimer tools.', true);
  let input: unknown;
  try {
    input = JSON.parse(call.arguments || '{}');
  } catch {
    return answer('The call’s arguments are not JSON.', true);
  }
  try {
    const result = await tools.call(call.name, input, call.toolUseId, signal);
    const images = result.images
      .filter((image) => image.data.length <= BOT_TOOL_RESULT_IMAGE_MAX_CHARS)
      .slice(0, BOT_TOOL_RESULT_IMAGES_MAX);
    const left = result.images.length - images.length;
    const note =
      left > 0 ? `\n\n(${left} image${left === 1 ? '' : 's'} too large to pass to the host.)` : '';
    return answer(`${result.text}${note}`, result.isError, images);
  } catch (error) {
    return answer(error instanceof Error ? error.message : 'The tool failed.', true);
  }
}

/**
 * How many bytes a result's text and images may take, as JSON: Claude Code
 * writes the result into one stream-json line twice (the message's content
 * and `tool_use_result`), and the runner drops a line past
 * `BOT_TURN_OUTPUT_LINE_MAX_CHARS` whole, with the call's end in it. The
 * rest of the line (ids, the event's envelope) is under the room left.
 */
const TOOL_RESULT_LINE_BYTES = Math.floor((BOT_TURN_OUTPUT_LINE_MAX_CHARS - 8_000) / 2);

/**
 * A result inside one transcript line, which also keeps it inside one link
 * frame: its images dropped first, then its text cut from the end, with a
 * note of each so the bot knows it saw less.
 */
function fitResult(result: BotToolResultMessage): BotToolResultMessage {
  const text = Array.from(result.text).slice(0, BOT_TOOL_RESULT_MAX_CHARS).join('');
  let fitted: BotToolResultMessage = { ...result, text };
  const size = (message: BotToolResultMessage) =>
    Buffer.byteLength(JSON.stringify({ text: message.text, images: message.images ?? [] }));
  const fits = (message: BotToolResultMessage) => size(message) <= TOOL_RESULT_LINE_BYTES;
  while (!fits(fitted) && fitted.images && fitted.images.length > 0) {
    const images = fitted.images.slice(0, -1);
    fitted = {
      ...fitted,
      images,
      text: `${fitted.text}\n\n(An image was too large to pass to the host.)`,
    };
    if (images.length === 0) delete fitted.images;
  }
  if (fits(fitted)) return fitted;
  const note = '\n\n(The result was cut: too long to pass to the host.)';
  let chars = Array.from(fitted.text);
  // Escaping can grow text up to six times; shrink by what is over, then step.
  while (chars.length > 0 && !fits({ ...fitted, text: chars.join('') + note })) {
    const over = size({ ...fitted, text: chars.join('') + note }) - TOOL_RESULT_LINE_BYTES;
    chars = chars.slice(0, Math.max(0, chars.length - Math.max(1, Math.ceil(over / 6))));
  }
  return { ...fitted, text: chars.join('') + note };
}
