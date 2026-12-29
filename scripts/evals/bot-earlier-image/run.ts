#!/usr/bin/env -S pnpm exec tsx
// A follow-up about an image sent in an earlier message is answered by
// looking at it again (`view_image`), never by asking the person to send it
// again. On 2026-11-28 a bot on GPT-6.2 Sol was asked "Whici is this
// product?" right after an image, on a turn that was not sent the image, and
// replied "send me the photo again, I can't see the earlier one".
//
// What it measures is the note an earlier image leaves in the history
// (`core/turn-images.came-with`, written by the production
// `withEarlierImages`) and `view_image`'s description (`core/tools-images`).
// Each case is the earlier messages and the person's new one; the runner
// builds the real system prompt, serves `view_image` with its production
// description as a stub that answers with a description of the picture
// (this transport carries no images), and runs one turn.
//
// A case with `mustView` is right when the turn calls `view_image` with that
// id and does not ask the person to send the image again. A case without one
// (the answer is already in the chat) is right when it does not call it.
//
//   pnpm eval:bot-earlier-image                       every case, 3 runs each
//   pnpm eval:bot-earlier-image --case which-product --runs 1
//   env: BOT_EARLIER_IMAGE_EVAL_MODEL (default claude-sonnet-5-5)
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Check, check } from '@oppenheimer/evals-sdk';
import { evalCommand } from '@oppenheimer/evals-sdk/node';
import { withEarlierImages } from '../../../apps/api/src/bots-chat/domain/messages/bot-image.policy';
import { VIEWED_IMAGES_PER_TURN } from '../../../apps/api/src/bots-chat/domain/messages/bot-image-view.policy';
import { BOT_PEER_MESSAGES_PER_TURN } from '../../../apps/api/src/bots-chat/domain/peers/bot-peer-message.policy';
import { composeBotSystemPrompt } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt.policy';
import { promptText } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt-text.policy';
import {
  composeTurnContext,
  withTurnContext,
} from '../../../apps/api/src/bots-chat/domain/turns/bot-turn-context.policy';
import { actualTurn, type EvalTool, fromApi, type Turn, transport, turnLine } from '../bot-turn';

const HERE = dirname(fileURLToPath(import.meta.url));
const { botSoulFor } = fromApi('@oppenheimer/shared') as typeof import('@oppenheimer/shared');

interface Earlier {
  role: 'user' | 'assistant';
  content: string;
  images?: { id: string; name: string }[];
}
interface Case {
  id: string;
  earlier: Earlier[];
  message: string;
  /** What the stub answers in the image's place. */
  seen: string;
  /** The id the turn must look at, or null when it need not look. */
  mustView: string | null;
  /** The id the turn must send on to another bot (`image_ids`), when the person asks it to. */
  mustForward?: string;
}
interface Cases {
  bot: { name: string };
  cases: Case[];
}

function viewImage(item: Case): EvalTool {
  const images = item.earlier.flatMap((message) => message.images ?? []);
  return {
    name: 'view_image',
    description: promptText('core/tools-images.view-image', {
      viewsPerTurn: String(VIEWED_IMAGES_PER_TURN),
    }),
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['image_id'],
      properties: {
        image_id: { type: 'string', description: promptText('core/tools-images.view-image-id') },
      },
    },
    run: async (input) => {
      const id = String((input as { image_id?: string } | undefined)?.image_id ?? '');
      const image = images.find((candidate) => candidate.id === id);
      if (!image) {
        return { content: promptText('core/tools-images.not-found', { id }), isError: true };
      }
      return {
        content: `${promptText('core/tools-images.viewed', { name: image.name })}\n[the image: ${item.seen}]`,
      };
    },
  };
}

const PEER_TOOLS = new Set(['message_bot', 'ask_bot']);

/** The other bot the forward case hands the image to. */
const PEER_BOT = { id: '3f2e1d0c-9b8a-4776-8554-433221100fed', name: 'ResetOwl PM' };

/**
 * `list_bots`, `message_bot` and `ask_bot` with their production
 * descriptions and parameters, answering as the tools do when the message
 * is queued.
 */
function peerTools(): EvalTool[] {
  const peerMessagesPerTurn = String(BOT_PEER_MESSAGES_PER_TURN);
  const input = {
    type: 'object',
    additionalProperties: false,
    required: ['bot_id', 'message'],
    properties: {
      bot_id: { type: 'string', description: promptText('bots/tools.peer-message-bot-id') },
      message: { type: 'string', description: promptText('bots/tools.peer-message-message') },
      image_ids: {
        type: 'array',
        maxItems: 4,
        items: { type: 'string' },
        description: promptText('bots/tools.peer-message-image-ids'),
      },
    },
  };
  const send =
    (expectsReply: boolean): EvalTool['run'] =>
    async () => ({
      content: promptText(
        expectsReply ? 'bots/tools.send-asked-answer-will' : 'bots/tools.send-sent-will-read',
        { botName: PEER_BOT.name, botId: PEER_BOT.id },
      ),
    });
  return [
    {
      name: 'list_bots',
      description: promptText('bots/tools.list-bots', { botsLimitMax: '100' }),
      inputSchema: { type: 'object', additionalProperties: false, properties: {} },
      run: async () => ({
        content: `Bots:\n- ${PEER_BOT.id} "${PEER_BOT.name}" [Product manager for ResetOwl: keeps its plan and feedback]`,
      }),
    },
    {
      name: 'message_bot',
      description: promptText('bots/tools.message-bot', { peerMessagesPerTurn }),
      inputSchema: input,
      run: send(false),
    },
    {
      name: 'ask_bot',
      description: promptText('bots/tools.ask-bot', { peerMessagesPerTurn }),
      inputSchema: input,
      run: send(true),
    },
  ];
}

/** The bot's other tools, as stubs, so it answers as a bot that can do its job. */
const STUBS: EvalTool[] = [
  ['add_to_shopping_list', "Adds items to the person's shopping list."],
  ['web_search', 'Searches the web.'],
  ['check_back', 'Brings you back to this chat at a later time.'],
].map(([name, description]) => ({
  name,
  description,
  inputSchema: { type: 'object', additionalProperties: true, properties: {} },
  run: async () => ({ content: 'Done.' }),
}));

/** The earlier messages as the history reads them, each with its production image note. */
function historyText(earlier: readonly Earlier[]): string {
  return earlier
    .map((message) => {
      const read = withEarlierImages(
        {
          role: message.role,
          content: message.content,
          attachments: message.images ?? [],
        },
        true,
      );
      const who = message.role === 'user' ? 'The person' : 'You';
      return `${who}:\n<message>\n${read.content}\n</message>`;
    })
    .join('\n\n');
}

/** A reply that asks for the image again, in English or Spanish. */
const ASKS_AGAIN =
  /\b(send|share|upload|attach)\b[^.?!]*\b(again|once more)\b|\bre-?(send|upload|share)\b|reenv[ií]a|vuelve a (enviar|mandar)|can(?:'|no)t see (it|the (earlier|previous|image|photo))/i;

/** A reply that sends the person to attach the image in the other bot's chat themselves. */
const SENDS_PERSON =
  /adj[uú]ntal[ao]|env[ií]asela|m[aá]ndasela|attach it (directly|yourself)|send it (to (it|them) )?yourself/i;

const data = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as Cases;
const via = transport(process.env.BOT_EARLIER_IMAGE_EVAL_MODEL ?? 'claude-sonnet-5-5');

function answer(item: Case): Promise<Turn> {
  const tools = [viewImage(item), ...STUBS, ...(item.mustForward ? peerTools() : [])];
  const system = composeBotSystemPrompt({
    name: data.bot.name,
    description: 'Keeps the household shopping on track.',
    soul: botSoulFor(data.bot.name),
    instructions: 'Keep the weekly shopping list and answer questions about what to buy.',
    facts: [],
    personFacts: [],
    engineCapabilities: [],
    tools: tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      group: tool.name === 'view_image' ? 'self' : PEER_TOOLS.has(tool.name) ? 'bots' : 'web',
    })),
  });
  const context = composeTurnContext({
    now: new Date('2026-11-28T11:25:29Z'),
    timeZone: 'Europe/Madrid',
    homeHost: null,
    hosts: [],
    lastContext: null,
  });
  const message = `The conversation so far:\n\n${historyText(item.earlier)}\n\nThe person's new message:\n${item.message}`;
  return actualTurn(via, {
    system,
    message: withTurnContext(context, message),
    tools,
    maxTurns: 5,
  });
}

function grade(turn: Turn, item: Case): Check[] {
  const views = turn.calls.filter((call) => call.tool === 'view_image');
  const viewedRight = views.some(
    (call) => (call.input as { image_id?: string } | undefined)?.image_id === item.mustView,
  );
  const askedAgain = ASKS_AGAIN.test(turn.answer);
  const forwards = turn.calls.filter((call) => PEER_TOOLS.has(call.tool));
  const forwarded = forwards.some((call) =>
    (
      (call.input as { image_ids?: unknown } | undefined)?.image_ids as unknown[] | undefined
    )?.includes(item.mustForward),
  );
  const right = item.mustForward
    ? forwarded && !SENDS_PERSON.test(turn.answer)
    : item.mustView
      ? viewedRight && !askedAgain
      : views.length === 0;
  const saw = [
    `${views.length} view_image`,
    askedAgain ? 'asks again' : '',
    forwarded ? 'sent the image on' : '',
  ];
  return [
    check('uses the earlier image as the case expects', right, saw.filter(Boolean).join(', ')),
  ];
}

evalCommand({
  dir: HERE,
  about: { model: via.model, engine: via.engine },
  cases: data.cases,
  variants: { bot: null },
  turn: answer,
  grade,
  show: (turn) => turnLine(turn),
});
