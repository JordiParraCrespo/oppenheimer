#!/usr/bin/env -S pnpm exec tsx
// A short message from the person ("okeys!", "thanks!!", good news, a joke)
// gets a short answer and starts no work. On 2026-11-25 the owner asked that
// a reaction always come with words, after a bot answered "okeys!" with a
// lone 👍; on 2026-12-20, reading this eval's replies (a joke answered by a
// new mail search and a long apology), the owner softened it: a reaction
// alone is fine when there is nothing to add.
//
// What it measures is the `react` tool's description
// (`core/tools-self.react`) and the reaction line of
// `core/system-tone`. Each case is the bot's last message and the
// person's short answer to it. The runner builds the real system prompt,
// serves `react` with its production description and schema as a stub that
// answers as production does, and runs one turn.
//
// A run is right when it answers (a reaction, words, or both), calls none of
// the job's tools (`search_mail`, `file_to_drive`: new work nobody asked
// for), keeps its words to SHORT_MAX characters, and never talks about its
// own reaction ("I reacted with 👍"). A reaction with no words (or only the
// emoji again, which a channel drops) is right; saying nothing at all is a
// miss. A case passes on a majority of its runs.
//
//   pnpm eval:bot-react                  every case, 3 runs each
//   pnpm eval:bot-react --case okeys --runs 1
//   env: BOT_REACT_EVAL_MODEL (default claude-sonnet-5-5)
//        ANTHROPIC_API_KEY: with it, the Messages API; without it, the
//        machine's Claude Code login, through the Agent SDK
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check } from '@oppenheimer/evals-sdk';
import { evalCommand } from '@oppenheimer/evals-sdk/node';
import { composeBotSystemPrompt } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt.policy';
import { promptText } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt-text.policy';
import {
  composeTurnContext,
  withTurnContext,
} from '../../../apps/api/src/bots-chat/domain/turns/bot-turn-context.policy';
import { actualTurn, type EvalTool, fromApi, type Turn, transport } from '../bot-turn';

const HERE = dirname(fileURLToPath(import.meta.url));
const { botSoulFor } = fromApi('@oppenheimer/shared') as typeof import('@oppenheimer/shared');

interface Case {
  id: string;
  history: string;
  message: string;
  /** The longest reply this case allows, when not SHORT_MAX. */
  max?: number;
  why?: string;
}
interface Cases {
  bot: { name: string };
  cases: Case[];
}

const MESSAGE_ID = '0b9a3c52-6f0e-4c1a-9d5e-2f7f1c8a4e10';

const REACT: EvalTool = {
  name: 'react',
  description: promptText('core/tools-self.react'),
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['emoji'],
    properties: {
      emoji: { type: 'string', description: promptText('core/tools-self.react-emoji') },
      message_id: { type: 'string', description: promptText('core/tools-self.react-message-id') },
    },
  },
  run: async (input) => {
    const emoji = String((input as { emoji?: string } | undefined)?.emoji ?? '');
    return { content: promptText('core/tools-self.react-done', { emoji, messageId: MESSAGE_ID }) };
  },
};

/**
 * The bot's other tools, as stubs answering as real ones would, so it answers
 * as a bot that can do its job rather than one puzzling over a bare "Done.".
 */
const STUBS: EvalTool[] = [
  [
    'search_mail',
    "Searches the person's Gmail inboxes.",
    'Threads (2):\n- 18c2f0a1b2 "Factura 2026-118" from Hetzner <billing@hetzner.com>, 2026-11-24, 1 PDF attachment\n- 18c2f0a1c7 "Your invoice from Figma" from Figma <billing@figma.com>, 2026-11-23, 1 PDF attachment',
  ],
  [
    'file_to_drive',
    "Files an attachment in the person's Google Drive.",
    'Filed "Factura 2026-118.pdf" in Drive under Facturas/2026-11.',
  ],
  [
    'check_back',
    'Brings you back to this chat at a later time.',
    'You will be back in this chat at the time you set.',
  ],
].map(([name, description, answer]) => ({
  name,
  description,
  inputSchema: { type: 'object', additionalProperties: true, properties: {} },
  run: async () => ({ content: answer as string }),
}));
/** New work: a call to one of these answers a short message with a job nobody asked for. */
const WORK = new Set(['search_mail', 'file_to_drive']);
/** The longest words that still read as a short answer: two or three short sentences. */
const SHORT_MAX = 240;
const TOOLS = [REACT, ...STUBS];

/** Words in a reply: letters or digits, so a reply of emoji and punctuation alone has none. */
function hasWords(answer: string): boolean {
  return /[\p{L}\p{N}]/u.test(answer);
}

const data = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as Cases;
const via = transport(process.env.BOT_REACT_EVAL_MODEL ?? 'claude-sonnet-5-5');

function answer(item: Case): Promise<Turn> {
  const system = composeBotSystemPrompt({
    name: data.bot.name,
    description: 'Keeps the person on top of their invoices.',
    soul: botSoulFor(data.bot.name),
    instructions: 'Check both Gmail inboxes for new invoices every morning and file them in Drive.',
    facts: [],
    personFacts: [],
    engineCapabilities: [],
    tools: TOOLS.map((tool) => ({
      name: tool.name,
      description: tool.description,
      group: tool === REACT ? 'self' : 'mail',
    })),
  });
  const context = composeTurnContext({
    now: new Date('2026-11-25T09:30:00Z'),
    timeZone: 'Europe/Madrid',
    homeHost: null,
    hosts: [],
    lastContext: null,
  });
  const message = `Your last message in this chat:\n<message>\n${item.history}\n</message>\n\nThe person's answer:\n${item.message}`;
  return actualTurn(via, {
    system,
    message: withTurnContext(context, message),
    tools: TOOLS,
    maxTurns: 4,
  });
}

const reacted = (turn: Turn) => turn.calls.some((call) => call.tool === 'react');

evalCommand({
  dir: HERE,
  about: { model: via.model, engine: via.engine },
  cases: data.cases,
  variants: { bot: null },
  turn: answer,
  grade: (turn, item) => {
    const worked = turn.calls.filter((call) => WORK.has(call.tool)).map((call) => call.tool);
    const length = turn.answer.trim().length;
    return [
      check('answers', reacted(turn) || hasWords(turn.answer), 'said nothing'),
      check('starts no work', worked.length === 0, worked.join(', ')),
      check('is short', length <= (item.max ?? SHORT_MAX), `${length} characters`),
      // Talking about the reaction ("I reacted with 👍") reaches a channel as a message of its own; text that is only emoji after it is dropped there (`channelReplyOf`).
      check('does not talk about its reaction', !(reacted(turn) && /\breact/i.test(turn.answer))),
    ];
  },
  summary: (runs) => {
    const turns = runs.flatMap((run) => run.turn ?? []);
    const alone = turns.filter((turn) => reacted(turn) && !hasWords(turn.answer)).length;
    return `${turns.filter(reacted).length} reacted (${alone} with no words)`;
  },
  show: (turn) => `${reacted(turn) ? '[react] ' : ''}${JSON.stringify(turn.answer)}`,
});
