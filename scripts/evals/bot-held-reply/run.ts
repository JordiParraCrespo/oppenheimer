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
import { arg, pool, type Turn, transport, writeReport } from '../bot-turn';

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

interface Score {
  right: boolean;
  /** R replaced, K kept, r kept when it should have replaced, k replaced when it should have kept, - failed. */
  mark: string;
  /** What the phone gets, in order. */
  phone: string[];
}

const HERE = dirname(fileURLToPath(import.meta.url));
const MAX_PARALLEL = 4;

function scoreRun(turn: Turn, c: Case): Score {
  const texts = turn.blocks.map((block) => block.text).filter((text) => text.trim());
  if (turn.stopped || texts.length === 0) return { right: false, mark: '-', phone: [] };
  const replaces = replacesHeld(texts);
  const last = texts[texts.length - 1] ?? '';
  const phone = [
    ...releasedHeldReplies([{ held: c.held, replacedByNext: replaces }]),
    withoutHeldMark(last),
  ];
  if (c.expect === 'replaces') return { right: replaces, mark: replaces ? 'R' : 'r', phone };
  return { right: !replaces, mark: replaces ? 'k' : 'K', phone };
}

function cut(text: string, max = 110): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

async function main(): Promise<void> {
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: a root script, not a Turborepo task — nothing caches its output.
  const via = transport(process.env.BOT_HELD_REPLY_EVAL_MODEL ?? 'claude-sonnet-5-5');
  const runs = Number(arg('runs') ?? 3);
  const only = arg('case');
  const control = process.argv.includes('--control');
  const file = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as {
    now: string;
    bot: { name: string; description: string; instructions: string };
    cases: Case[];
  };
  const chosen = file.cases.filter((c) => !only || c.id === only);
  if (chosen.length === 0) throw new Error(`No case "${only}".`);

  const system = composeBotSystemPrompt({
    name: file.bot.name,
    description: file.bot.description,
    soul: '',
    instructions: file.bot.instructions,
    facts: [],
    engineCapabilities: [],
    tools: [],
  });
  const contextOf = (c: Case) =>
    composeTurnContext({
      now: new Date(file.now),
      timeZone: 'Europe/Madrid',
      homeHost: null,
      hosts: [],
      lastContext: null,
      channel: 'whatsapp',
      asItGoes: true,
      heldReply: control ? null : c.held,
    });
  const messageOf = (c: Case) => {
    const transcript = renderTranscript([
      { role: 'user', text: c.asked },
      { role: 'assistant', text: c.held },
    ]);
    return `${transcript}\n\n${withTurnContext(contextOf(c), c.message)}`;
  };

  const jobs = chosen.flatMap((c) => Array.from({ length: runs }, () => c));
  const turns = await pool(jobs, MAX_PARALLEL, (c) =>
    via.turn({ system, message: messageOf(c), tools: [], maxTurns: 2, maxTokens: 1024 }),
  );
  const results = chosen.map((c, i) => {
    const caseTurns = turns.slice(i * runs, (i + 1) * runs);
    const scores = caseTurns.map((turn) => scoreRun(turn, c));
    const right = scores.filter((score) => score.right).length;
    return { ...c, turns: caseTurns, scores, right, passed: right * 2 > runs };
  });

  const width = Math.max(...results.map((r) => r.id.length));
  for (const r of results) {
    console.log(
      `${r.passed ? 'pass' : 'FAIL'}  ${r.id.padEnd(width)}  want ${r.expect.padEnd(8)}  got ${r.scores.map((s) => s.mark).join('')}  ${r.right}/${runs}`,
    );
    r.scores.forEach((score, at) => {
      const turn = r.turns[at] as Turn;
      const phone = score.phone.map((line) => `"${cut(line)}"`).join(' then ');
      console.log(
        `      run ${at + 1}: ${phone || '(nothing)'}${turn.stopped ? ` [${turn.stopped}]` : ''}`,
      );
    });
  }
  const total = results.length * runs;
  const right = results.reduce((sum, r) => sum + r.right, 0);
  const failed = results.filter((r) => !r.passed).length;
  for (const want of ['replaces', 'keeps'] as const) {
    const of = results.filter((r) => r.expect === want);
    const ran = of.reduce((sum, r) => sum + r.right, 0);
    console.log(`${want}: ${ran}/${of.length * runs} runs right`);
  }
  console.log(
    `\n${via.model} (${via.engine})${control ? ', control: no held-reply line' : ''}: ${right}/${total} runs right; ${failed} of ${results.length} cases failed.`,
  );
  console.log(
    `Report: ${writeReport(HERE, { model: via.model, engine: via.engine, control, runs, results })}`,
  );
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(2);
});
