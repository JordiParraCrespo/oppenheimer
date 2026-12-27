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
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BOT_SKILL_CURATOR_PROMPT,
  type CurationSkill,
  composeCurationRequest,
  readCuration,
} from '../../../apps/api/src/bots-chat/domain/skills/bot-skill-curation.policy';
import { arg, pool, transport, writeReport } from '../bot-turn';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');

interface Case {
  id: string;
  why: string;
  expect: { merges: { names: string[] }[]; mustInclude?: string[]; neverNames?: string[] };
  skills: { name: string; description: string; body: string }[];
  others: { name: string; why: "the person's" | 'pinned'; description: string }[];
}

interface Judged {
  id: string;
  run: number;
  answer: string;
  said: string;
  pass: boolean;
  miss: string | null;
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

async function main(): Promise<void> {
  const all: Case[] = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')).cases;
  const only = arg('case');
  const runs = Number(arg('runs') ?? 3);
  const cases = all.filter((each) => !only || each.id === only);
  if (cases.length === 0) throw new Error(`No case ${only}`);
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: a root script, not a Turborepo task — nothing caches its output.
  const model = transport(process.env.BOT_SKILL_CURATION_EVAL_MODEL ?? 'claude-opus-5-5');
  console.log(`model ${model.model} (${model.engine}), ${runs} run(s); prompt ${digest()}\n`);

  const jobs = cases.flatMap((each) => Array.from({ length: runs }, (_, run) => ({ each, run })));
  const judged: Judged[] = await pool(jobs, 6, async ({ each, run }) => {
    const { all: skills, whole } = skillsOf(each);
    const turn = await model.turn({
      system: BOT_SKILL_CURATOR_PROMPT,
      message: composeCurationRequest(skills, whole),
      tools: [],
      maxTurns: 1,
      maxTokens: 6000,
    });
    const { said, miss } = judge(each, turn.answer, whole);
    return { id: each.id, run, answer: turn.answer, said, pass: miss === null, miss };
  });

  const width = Math.max(...cases.map((each) => each.id.length));
  for (const each of cases) {
    const mine = judged.filter((one) => one.id === each.id);
    const marks = mine.map((one) => (one.pass ? '✓' : '✗')).join('');
    console.log(
      `${each.id.padEnd(width)}  ${marks}  ${mine.map((one) => one.miss ?? one.said).join(' | ')}`,
    );
  }
  const summary = {
    prompt: digest(),
    pass: `${judged.filter((one) => one.pass).length}/${judged.length}`,
  };
  console.table([summary]);
  const report = writeReport(HERE, {
    commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT }).toString().trim(),
    model: model.model,
    engine: model.engine,
    runs,
    summary,
    results: judged,
  });
  console.log(`report: ${report}`);
  const failing = cases.filter((each) => {
    const mine = judged.filter((one) => one.id === each.id);
    return mine.filter((one) => one.pass).length * 2 <= mine.length;
  });
  if (failing.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
