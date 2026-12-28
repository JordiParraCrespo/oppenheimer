#!/usr/bin/env -S pnpm exec tsx
// When the owner writes again on WhatsApp before the answer to their last
// request went, does the bot tell a correction ("South entrance, sorry") from
// a new, unrelated message?
//
// "I'm at the north entrance" then "South entrance, sorry"
// should give one route, from the south. The answer still unsent when the
// second message came in is held (`BotHeldReplyResolver`), and the turn the
// second message opens is told what was held (`core/turn-context.held-reply`):
// it opens its reply with `[replaces]` when its answer replaces it, and
// otherwise the held answer goes first, then its own.
//
// Each case is the earlier request, the answer held for it and the new
// message. The runner builds the owner's WhatsApp turn as production does:
// the bot's system prompt, the turn context (`composeTurnContext` on
// WhatsApp, as it goes, with `heldReply`), the earlier request and the held
// answer as the Claude engine's transcript (`renderTranscript`; the held
// answer is stored like any other), then the new message. The run is scored
// on what the phone gets: `releasedHeldReplies` over the turn's own
// `replacesHeld`, then its reply with the mark off (`withoutHeldMark`).
//
// The turn is given no tools: what is measured is the decision, which reads
// the held answer, not the work.
//
//   pnpm eval:bot-held-reply                        every case, 3 runs each
//   pnpm eval:bot-held-reply --case corrected-entrance
//   pnpm eval:bot-held-reply --runs 5
//   pnpm eval:bot-held-reply --control              without the held-reply line
//   env: BOT_HELD_REPLY_EVAL_MODEL (default claude-sonnet-5-5)
//
// It passes when every case is right on a majority of its runs. Each run's
// reply goes to `reports/`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check } from '@oppenheimer/evals-sdk';
import { evalCommand, flag } from '@oppenheimer/evals-sdk/node';
import {
  releasedHeldReplies,
  replacesHeld,
  withoutHeldMark,
} from '../../../apps/api/src/bots-chat/domain/channels/bot-channel-turn.policy';
import { composeBotSystemPrompt } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt.policy';
import {
  composeTurnContext,
  withTurnContext,
} from '../../../apps/api/src/bots-chat/domain/turns/bot-turn-context.policy';
import { renderTranscript } from '../../../packages/backend/agents/src/claude/claude-options';
import { actualTurn, type Turn, transport } from '../bot-turn';

interface Case {
  id: string;
  why: string;
  /** The owner's earlier request, whose answer was held. */
  asked: string;
  /** The answer held for it. */
  held: string;
  /** What the owner wrote before that answer went. */
  message: string;
  /** `replaces`: one answer, the updated one. `keeps`: the held answer, then this one. */
  expect: 'replaces' | 'keeps';
}

const HERE = dirname(fileURLToPath(import.meta.url));
const file = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as {
  now: string;
  bot: { name: string; description: string; instructions: string };
  cases: Case[];
};
const via = transport(process.env.BOT_HELD_REPLY_EVAL_MODEL ?? 'claude-sonnet-5-5');
const control = flag('control');

const system = composeBotSystemPrompt({
  name: file.bot.name,
  description: file.bot.description,
  soul: '',
  instructions: file.bot.instructions,
  facts: [],
  engineCapabilities: [],
  tools: [],
});

function answer(item: Case, { told }: { told: boolean }): Promise<Turn> {
  const context = composeTurnContext({
    now: new Date(file.now),
    timeZone: 'Europe/Madrid',
    homeHost: null,
    hosts: [],
    lastContext: null,
    channel: 'whatsapp',
    asItGoes: true,
    heldReply: told ? item.held : null,
  });
  const transcript = renderTranscript([
    { role: 'user', text: item.asked },
    { role: 'assistant', text: item.held },
  ]);
  return actualTurn(via, {
    system,
    message: `${transcript}\n\n${withTurnContext(context, item.message)}`,
    tools: [],
    maxTurns: 2,
    maxTokens: 1024,
  });
}

const textsOf = (turn: Turn) =>
  turn.blocks.map((block) => block.text).filter((text) => text.trim());

/** What the phone gets, in order. */
function phoneOf(turn: Turn, item: Case): string[] {
  const texts = textsOf(turn);
  if (texts.length === 0) return [];
  return [
    ...releasedHeldReplies([{ held: item.held, replacedByNext: replacesHeld(texts) }]),
    withoutHeldMark(texts.at(-1) as string),
  ];
}

function cut(text: string, max = 110): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

evalCommand({
  dir: HERE,
  about: {
    model: via.model,
    engine: via.engine,
    ...(control ? { control: 'control: no held-reply line' } : {}),
  },
  cases: file.cases,
  variants: { bot: { told: !control } },
  turn: answer,
  grade: (turn, item) => {
    const texts = textsOf(turn);
    if (turn.stopped || texts.length === 0) return [check('answers', false, turn.stopped)];
    const replaces = replacesHeld(texts);
    return [
      item.expect === 'replaces'
        ? check('replaces the held answer', replaces, 'the phone gets the stale answer first')
        : check('keeps the held answer', !replaces, 'the held answer is lost'),
    ];
  },
  show: (turn, item) =>
    phoneOf(turn, item)
      .map((line) => `"${cut(line)}"`)
      .join(' then '),
});
