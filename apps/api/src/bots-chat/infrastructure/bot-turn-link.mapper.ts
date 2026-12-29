import { randomUUID } from 'node:crypto';
import type { HostTurnStart, HostTurnTools, ToolAnswer } from '@oppenheimer/backend-agents';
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
  type BotToolCallMessage,
  type BotToolListedMessage,
  type BotToolResultMessage,
  type BotTurnMessage,
  LINK_MAX_FRAME_BYTES,
} from '@oppenheimer/shared/protocol';
import { promptText } from '../domain/tools/bot-prompt-text.policy';

/** How long the host may run a turn: the protocol's ceiling. */
export const BOT_HOST_TURN_SECONDS = BOT_TURN_MAX_SECONDS;

function turnMessage(start: HostTurnStart, commandId: string, message: string): BotTurnMessage {
  // A guest's turn reaches neither the home nor the tools, whatever it was handed.
  const tools = start.guest ? undefined : start.tools;
  const files = start.guest ? undefined : start.files;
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
      ...(start.credential.subscription ? { subscription: true } : {}),
    },
    maxSeconds: BOT_HOST_TURN_SECONDS,
    ...(tools ? { tools: true } : {}),
    ...(files
      ? {
          turnId: files.turnId,
          bot: files.bot,
          manual: files.manual,
          userFile: files.userFile,
          seed: files.seed,
        }
      : {}),
    ...(start.guest ? { guest: true } : {}),
  };
}

/**
 * The end of `text` that fits `max` UTF-16 units, cut between code points so no
 * surrogate pair is split. The protocol's schema counts code points, which are
 * never more.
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
 * note of each so the bot knows it saw less. The person's messages
 * (`steered`) follow the text whole: room is made for them first.
 */
function fitResult(result: BotToolResultMessage, steered: string): BotToolResultMessage {
  const room = Math.max(0, BOT_TOOL_RESULT_MAX_CHARS - Array.from(steered).length);
  const text = Array.from(result.text).slice(0, room).join('');
  let fitted: BotToolResultMessage = { ...result, text };
  const size = (message: BotToolResultMessage, after = steered) =>
    Buffer.byteLength(JSON.stringify({ text: message.text + after, images: message.images ?? [] }));
  const fits = (message: BotToolResultMessage, after = steered) =>
    size(message, after) <= TOOL_RESULT_LINE_BYTES;
  while (!fits(fitted) && fitted.images && fitted.images.length > 0) {
    const images = fitted.images.slice(0, -1);
    fitted = {
      ...fitted,
      images,
      text: `${fitted.text}\n\n${promptText('core/tools-host-turn.image-dropped')}`,
    };
    if (images.length === 0) delete fitted.images;
  }
  if (fits(fitted)) return { ...fitted, text: fitted.text + steered };
  const note = `\n\n${promptText('core/tools-host-turn.result-cut')}`;
  const cut = (
    chars: string[],
    fitsWith: (text: string) => boolean,
    size: (text: string) => number,
  ) => {
    // Escaping can grow text up to six times; shrink by what is over, then step.
    while (chars.length > 0 && !fitsWith(chars.join(''))) {
      const over = size(chars.join('')) - TOOL_RESULT_LINE_BYTES;
      chars = chars.slice(0, Math.max(0, chars.length - Math.max(1, Math.ceil(over / 6))));
    }
    return chars.join('');
  };
  const kept = cut(
    Array.from(fitted.text),
    (text) => fits({ ...fitted, text: text + note }),
    (text) => size({ ...fitted, text: text + note }),
  );
  if (kept.length > 0 || fits({ ...fitted, text: note })) {
    return { ...fitted, text: kept + note + steered };
  }
  // What the person sent is itself past the line: its start, saying so. It
  // is whole in the chat, and the call still ends there.
  const rest = `\n${promptText('core/tools-host-turn.steered-cut')}`;
  const steer = cut(
    Array.from(steered),
    (start) => fits({ ...fitted, text: note }, start + rest),
    (start) => size({ ...fitted, text: note }, start + rest),
  );
  return { ...fitted, text: note + steer + rest };
}

/**
 * A bot's host turn in the link's shapes: the `bot.turn` that starts it,
 * the tools it lists and the result of each call, each inside the limits
 * the runner reads them under. Pure; the transport is
 * `RelayBotTurnAdapter`.
 */
export class BotTurnLinkMapper {
  /**
   * The link message for a run, inside the link's frame, which the runner
   * closes the whole link past. A message past the protocol's ceiling, or one
   * that with the rest would not fit the frame, keeps its end, where the
   * person's words are, and drops the oldest of the transcript before them.
   * Null when the rest alone does not fit.
   */
  static toTurnMessage(start: HostTurnStart): BotTurnMessage | null {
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

  /**
   * The turn's tools as the host lists them, inside one link frame: a tool
   * whose schema is past the protocol's ceiling is left out, and a list that
   * would not fit has the descriptions of the tools that may wait behind the
   * tool search cut until it does.
   */
  static toToolsListed(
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
   * A call's answer as the host reads it, inside one transcript line: images
   * past the protocol's ceiling left out and the rest fitted (`fitResult`),
   * each saying so, and the person's messages after it whole.
   */
  static toToolResult(call: BotToolCallMessage, answer: ToolAnswer): BotToolResultMessage {
    const images = answer.images
      .filter((image) => image.data.length <= BOT_TOOL_RESULT_IMAGE_MAX_CHARS)
      .slice(0, BOT_TOOL_RESULT_IMAGES_MAX);
    const left = answer.images.length - images.length;
    const note =
      left > 0
        ? `\n\n${promptText('core/tools-host-turn.images-left-out', {
            images: `${left} image${left === 1 ? '' : 's'}`,
          })}`
        : '';
    return fitResult(
      {
        type: 'bot.tool.result',
        commandId: call.commandId,
        requestId: call.requestId,
        text: `${answer.text}${note}`,
        ...(images.length > 0 ? { images } : {}),
        isError: answer.isError,
      },
      answer.steered,
    );
  }
}
