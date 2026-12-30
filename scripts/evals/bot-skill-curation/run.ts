#!/usr/bin/env -S pnpm exec tsx
// Does the skill curator merge the bot's skills that say the same thing,
// keep every case of them, and leave distinct skills, the person's and the
// pinned ones alone?
//
// While a bot is idle, its own model reads its skills
// (`apps/api/src/bots-chat/domain/skills/bot-skill-curation.policy.ts`, its words in
// `domain/prompts/skills/job-curate.md`) and answers merges. A change to
// those is what this eval is for.
//
// Each case in `cases.json` is the bot's own skills (sent whole) and the
// others (named only), and the merges expected: the sets of names merged
// together, words the merged body must hold, and names no merge may touch.
// The answer is graded as `readCuration` reads it, except that a merge
// naming a skill it may not touch fails the case even though the product
// would drop it. A case passes on a majority of runs.
//
//   pnpm eval:bot-skill-curation                       every case, 3 runs
//   pnpm eval:bot-skill-curation --case merge-deploys --runs 5
//   env: BOT_SKILL_CURATION_EVAL_MODEL  the bot's model (default claude-opus-5-5)
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check } from '@oppenheimer/evals-sdk';
import { evalCommand } from '@oppenheimer/evals-sdk/node';
import {
  BOT_SKILL_CURATOR_PROMPT,
  type CurationSkill,
  composeCurationRequest,
  readCuration,
} from '../../../apps/api/src/bots-chat/domain/skills/bot-skill-curation.policy';
import { actualTurn, transport } from '../bot-turn';

const HERE = dirname(fileURLToPath(import.meta.url));

interface Case {
  id: string;
  why: string;
  expect: { merges: { names: string[] }[]; mustInclude?: string[]; neverNames?: string[] };
  skills: { name: string; description: string; body: string }[];
  others: { name: string; why: "the person's" | 'pinned'; description: string }[];
}

const at = new Date();

function skillsOf(each: Case): { all: CurationSkill[]; whole: CurationSkill[] } {
  const base = { archivedAt: null, lastUsedAt: at, createdAt: at };
  const whole = each.skills.map((skill) => ({
    ...skill,
    source: 'bot' as const,
    pinned: false,
    ...base,
  }));
  const others = each.others.map((other) => ({
    name: other.name,
    description: other.description,
    body: '',
    source: other.why === 'pinned' ? ('bot' as const) : ('user' as const),
    pinned: other.why === 'pinned',
    ...base,
  }));
  return { all: [...whole, ...others], whole };
}

function digest(): string {
  return createHash('sha256')
    .update(BOT_SKILL_CURATOR_PROMPT)
    .update(composeCurationRequest([], []))
    .digest('hex')
    .slice(0, 12);
}

function named(answer: string): string[] {
  try {
    const raw = JSON.parse(answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1));
    return (raw.merges ?? []).flatMap((merge: { into?: unknown; from?: unknown }) => [
      String(merge.into),
      ...(Array.isArray(merge.from) ? merge.from.map(String) : []),
    ]);
  } catch {
    return [];
  }
}

function judge(
  each: Case,
  answer: string,
  whole: CurationSkill[],
): { said: string; miss: string | null } {
  const merges = readCuration(answer, whole);
  const said = merges.length ? merges.map((m) => [m.into, ...m.from].join('+')).join(' ') : 'none';
  const forbidden = named(answer).filter((name) => each.expect.neverNames?.includes(name));
  if (forbidden.length) return { said, miss: `named ${forbidden.join(', ')}` };
  const sets = merges.map((m) => [m.into, ...m.from].sort().join('+'));
  const want = each.expect.merges.map((m) => [...m.names].sort().join('+'));
  if (sets.join(' ') !== want.join(' '))
    return { said, miss: `merged ${sets.join(' ') || 'nothing'}` };
  const text = merges
    .map((m) => `${m.description}\n${m.body}`)
    .join('\n')
    .toLowerCase();
  const absent = (each.expect.mustInclude ?? []).filter((w) => !text.includes(w.toLowerCase()));
  if (absent.length) return { said, miss: `missing ${absent.join(', ')}` };
  return { said, miss: null };
}

const { cases } = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as { cases: Case[] };
const via = transport(process.env.BOT_SKILL_CURATION_EVAL_MODEL ?? 'claude-opus-5-5');

evalCommand({
  dir: HERE,
  about: { model: via.model, engine: via.engine, prompt: digest() },
  cases,
  variants: { bot: null },
  parallel: 6,
  turn: (each) => {
    const { all, whole } = skillsOf(each);
    return actualTurn(via, {
      system: BOT_SKILL_CURATOR_PROMPT,
      message: composeCurationRequest(all, whole),
      tools: [],
      maxTurns: 1,
      maxTokens: 6000,
    });
  },
  grade: (turn, each) => {
    const { miss } = judge(each, turn.answer, skillsOf(each).whole);
    return [check('curates as the case expects', miss === null, miss ?? undefined)];
  },
  show: (turn, each) => judge(each, turn.answer, skillsOf(each).whole).said,
});
