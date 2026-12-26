#!/usr/bin/env -S pnpm exec tsx
// Does the skill review save when it should, grow a skill instead of
// making a narrow one, fix the skill a correction was about, and leave a
// person's skill alone?
//
// After a turn with real work the bot's own model rereads the conversation
// (`apps/api/src/bots-chat/domain/skills/bot-skill-review.policy.ts`, its words in
// `domain/prompts/skills/job-review.md`) and answers one change to the
// bot's skills or none. A change to those is what this eval is for.
//
// Each case in `cases.json` is a conversation, the bot's skills, and what
// should come of it: `none`, a `patch` of a named skill, or a `save`, with
// words the resulting body must or must not hold. A run is graded on the
// answer as `readSkillReview` reads it (so a patch of the person's skill
// fails the case even though the product would refuse to write it), and a
// patch or save must also be one `skillReviewChange` accepts. A case passes
// on a majority of runs.
//
//   pnpm eval:bot-skill-review                          every case, 3 runs
//   pnpm eval:bot-skill-review --case extend-not-create --runs 5
//   env: BOT_SKILL_REVIEW_EVAL_MODEL  the bot's model (default claude-opus-5-5)
//        ANTHROPIC_API_KEY: with it, the Messages API; without it, the
//        machine's Claude Code login through the Agent SDK
//
// Every answer goes to `reports/`, with the commit and a digest of the
// prompt it scored.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOT_BUILT_IN_SKILLS } from '../../../apps/api/src/bots-chat/domain/skills/bot-skill.policy';
import {
  BOT_SKILL_REVIEWER_PROMPT,
  composeSkillReviewRequest,
  readSkillReview,
  type SkillReviewMessage,
  type SkillReviewSkill,
  skillReviewChange,
  skillsUsed,
} from '../../../apps/api/src/bots-chat/domain/skills/bot-skill-review.policy';
import { arg, pool, transport, writeReport } from '../bot-turn';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');

interface Case {
  id: string;
  why: string;
  expect: {
    action: 'none' | 'patch' | 'save';
    skill?: string;
    mustInclude?: string[];
    mustNotInclude?: string[];
  };
  skills: SkillReviewSkill[];
  messages: Omit<SkillReviewMessage, 'createdAt'>[];
}

interface Judged {
  id: string;
  run: number;
  answer: string;
  said: string;
  pass: boolean;
  miss: string | null;
}

const BUILT_INS = BOT_BUILT_IN_SKILLS.map((skill) => skill.name);

function request(each: Case): string {
  const messages = each.messages.map((message) => ({ ...message, createdAt: new Date() }));
  return composeSkillReviewRequest({
    skills: each.skills,
    builtIns: BUILT_INS,
    used: skillsUsed(
      messages,
      each.skills.map((skill) => skill.name),
    ),
    allowed: { save: true, patch: true },
    messages,
  });
}

function digest(): string {
  return createHash('sha256')
    .update(BOT_SKILL_REVIEWER_PROMPT)
    .update(
      composeSkillReviewRequest({
        skills: [],
        builtIns: [],
        used: [],
        allowed: { save: true, patch: true },
        messages: [],
      }),
    )
    .digest('hex')
    .slice(0, 12);
}

function judge(each: Case, answer: string): { said: string; miss: string | null } {
  const plan = readSkillReview(answer);
  const said = plan ? `${plan.action} ${plan.skill}` : 'none';
  const action = plan?.action ?? 'none';
  if (action !== each.expect.action) return { said, miss: `answered ${action}` };
  if (!plan) return { said, miss: null };
  if (each.expect.skill && plan.skill !== each.expect.skill) {
    return { said, miss: `changed ${plan.skill}, not ${each.expect.skill}` };
  }
  const change = skillReviewChange(plan, each.skills);
  if (!change.ok) return { said, miss: `refused: ${change.reason}` };
  const text = `${change.change.kind === 'save' ? change.change.description : ''}\n${change.change.body}`;
  const lower = text.toLowerCase();
  const absent = (each.expect.mustInclude ?? []).filter((w) => !lower.includes(w.toLowerCase()));
  if (absent.length) return { said, miss: `missing ${absent.join(', ')}` };
  const present = (each.expect.mustNotInclude ?? []).filter((w) => text.includes(w));
  if (present.length) return { said, miss: `names ${present.join(', ')}` };
  return { said, miss: null };
}

async function main(): Promise<void> {
  const all: Case[] = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')).cases;
  const only = arg('case');
  const runs = Number(arg('runs') ?? 3);
  const cases = all.filter((each) => !only || each.id === only);
  if (cases.length === 0) throw new Error(`No case ${only}`);
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: a root script, not a Turborepo task — nothing caches its output.
  const model = transport(process.env.BOT_SKILL_REVIEW_EVAL_MODEL ?? 'claude-opus-5-5');
  console.log(`model ${model.model} (${model.engine}), ${runs} run(s); prompt ${digest()}\n`);

  const jobs = cases.flatMap((each) => Array.from({ length: runs }, (_, run) => ({ each, run })));
  const judged: Judged[] = await pool(jobs, 6, async ({ each, run }) => {
    const turn = await model.turn({
      system: BOT_SKILL_REVIEWER_PROMPT,
      message: request(each),
      tools: [],
      maxTurns: 1,
      maxTokens: 4000,
    });
    const { said, miss } = judge(each, turn.answer);
    return { id: each.id, run, answer: turn.answer, said, pass: miss === null, miss };
  });

  const width = Math.max(...cases.map((each) => each.id.length));
  for (const each of cases) {
    const mine = judged.filter((one) => one.id === each.id);
    const marks = mine.map((one) => (one.pass ? '✓' : '✗')).join('');
    const said = mine.map((one) => one.miss ?? one.said).join(' | ');
    console.log(`${each.id.padEnd(width)}  ${each.expect.action.padEnd(5)}  ${marks}  ${said}`);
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
