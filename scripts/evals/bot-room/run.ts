#!/usr/bin/env -S pnpm exec tsx
// Does a bot in a console group chat follow the room: answer when it is
// named, answer what is its own, and keep out of the rest?
//
// The owner asked (2026-12-03) for group chats where the bots "follow the
// conversation" and decide for themselves, with an @-mention as the way to
// make one answer. Each member's turn opens with what the room said since it
// last spoke (`groupChatOpening`, `bots/wake-group-chat`): named, it is told
// to answer; not named, to decide, and to reply only `[silent]` to keep out,
// which `groupChatReplyOf` posts to no one.
//
// Each case is a room's lines and the member that reads them. The runner
// builds that member's turn as production does: its system prompt with no
// tools, then the opening. It is scored on what production would post.
//
//   pnpm eval:bot-room                              every case, 3 runs each
//   pnpm eval:bot-room --case already-answered      one case
//   pnpm eval:bot-room --runs 5
//   pnpm eval:bot-room --control                    without the decide rule
//   env: BOT_ROOM_EVAL_MODEL (default claude-sonnet-5-5)
//        ANTHROPIC_API_KEY: with it, the Messages API; without it, the
//        machine's Claude Code login, through the Agent SDK
//
// It passes when every case is right on a majority of its runs. Each run's
// answer goes to `reports/`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type BotGroupChatLine,
  botLine,
  groupChatOpening,
  groupChatReplyOf,
  ownerLine,
} from '../../../apps/api/src/bots-chat/domain/bot-group-chat.policy';
import { composeBotSystemPrompt } from '../../../apps/api/src/bots-chat/domain/bot-prompt.policy';
import { promptText } from '../../../apps/api/src/bots-chat/domain/bot-prompt-text.policy';
import { arg, pool, type Turn, transport, writeReport } from '../bot-turn';

interface Bot {
  name: string;
  description: string;
  instructions: string;
}

interface Line {
  /** `owner`, or a key of `bots`. */
  from: string;
  text: string;
  /** Keys of `bots` the line names. */
  mentions?: string[];
}

interface Case {
  id: string;
  why: string;
  /** The member that reads the room, a key of `bots`. */
  you: string;
  lines: Line[];
  /** `answer`: something is posted. `silent`: the bot keeps out. */
  expect: 'answer' | 'silent';
}

interface Score {
  right: boolean;
  /** A answered, S kept out, a answered when it should have kept out, s kept out when it should have answered, - failed. */
  mark: string;
  posted: string | null;
}

const HERE = dirname(fileURLToPath(import.meta.url));
const MAX_PARALLEL = 4;
const ORG = 'a0000000-0000-4000-8000-000000000001';
const ROOM = 'b0000000-0000-4000-8000-000000000001';

function scoreRun(turn: Turn, c: Case): Score {
  const texts = turn.blocks.map((block) => block.text);
  const reply = groupChatReplyOf(
    { status: turn.stopped ? 'failed' : 'completed', error: turn.stopped ?? null },
    texts,
  );
  if (turn.stopped) return { right: false, mark: '-', posted: reply?.content ?? null };
  const silent = reply === null;
  const posted = reply?.content ?? null;
  if (c.expect === 'silent') return { right: silent, mark: silent ? 'S' : 'a', posted };
  return { right: !silent, mark: silent ? 's' : 'A', posted };
}

function cut(text: string, max = 140): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

async function main(): Promise<void> {
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: a root script, not a Turborepo task — nothing caches its output.
  const via = transport(process.env.BOT_ROOM_EVAL_MODEL ?? 'claude-sonnet-5-5');
  const runs = Number(arg('runs') ?? 3);
  const only = arg('case');
  const control = process.argv.includes('--control');
  const file = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as {
    room: string;
    bots: Record<string, Bot>;
    cases: Case[];
  };
  const chosen = file.cases.filter((c) => !only || c.id === only);
  if (chosen.length === 0) throw new Error(`No case "${only}".`);

  const members = Object.entries(file.bots).map(([key, bot]) => ({ id: key, name: bot.name }));
  const linesOf = (c: Case): BotGroupChatLine[] =>
    c.lines.map((line, at) => {
      const now = new Date(Date.UTC(2026, 11, 3, 12, at));
      const common = { organizationId: ORG, groupChatId: ROOM, mentions: line.mentions ?? [], now };
      if (line.from === 'owner') {
        return ownerLine({
          ...common,
          userId: 'owner',
          content: line.text,
          credentialScopes: null,
        });
      }
      if (!file.bots[line.from]) throw new Error(`No bot "${line.from}".`);
      return botLine({
        ...common,
        botId: line.from,
        turnId: `turn-${at}`,
        kind: 'message',
        content: line.text,
      });
    });
  const decide = promptText('bots/wake-group-chat.decide');
  const openingOf = (c: Case) => {
    const you = members.find((member) => member.id === c.you);
    if (!you) throw new Error(`No bot "${c.you}".`);
    const opening = groupChatOpening({ room: file.room, you, members, lines: linesOf(c) });
    return control ? opening.replace(decide, '') : opening;
  };
  // A turn in the room, with no tools: the eval is about whether it speaks.
  const systemOf = (c: Case) => {
    const bot = file.bots[c.you] as Bot;
    return composeBotSystemPrompt({
      name: bot.name,
      description: bot.description,
      soul: '',
      instructions: bot.instructions,
      facts: [],
      engineCapabilities: [],
      tools: [],
    });
  };

  const jobs = chosen.flatMap((c) => Array.from({ length: runs }, () => c));
  const turns = await pool(jobs, MAX_PARALLEL, (c) =>
    via.turn({
      system: systemOf(c),
      message: openingOf(c),
      tools: [],
      maxTurns: 2,
      maxTokens: 1024,
    }),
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
      `${r.passed ? 'pass' : 'FAIL'}  ${r.id.padEnd(width)}  want ${r.expect.padEnd(6)}  got ${r.scores.map((s) => s.mark).join('')}  ${r.right}/${runs}`,
    );
    r.scores.forEach((score, at) => {
      const turn = r.turns[at] as Turn;
      const said = score.posted === null ? '(nothing posted)' : cut(score.posted);
      console.log(`      run ${at + 1}: ${said}${turn.stopped ? ` [${turn.stopped}]` : ''}`);
    });
  }
  const total = results.length * runs;
  const right = results.reduce((sum, r) => sum + r.right, 0);
  const failed = results.filter((r) => !r.passed).length;
  console.log(
    `\n${via.model} (${via.engine})${control ? ', control: no decide rule' : ''}: ${right}/${total} runs right; ${failed} of ${results.length} cases failed.`,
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
