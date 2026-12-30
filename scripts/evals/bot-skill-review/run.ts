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
// Every answer goes to `reports/`, with a digest of the
// prompt it scored.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check } from '@oppenheimer/evals-sdk';
import { evalCommand } from '@oppenheimer/evals-sdk/node';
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
import { actualTurn, transport } from '../bot-turn';

const HERE = dirname(fileURLToPath(import.meta.url));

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

const { cases } = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as { cases: Case[] };
const via = transport(process.env.BOT_SKILL_REVIEW_EVAL_MODEL ?? 'claude-opus-5-5');

evalCommand({
  dir: HERE,
  about: { model: via.model, engine: via.engine, prompt: digest() },
  cases,
  variants: { bot: null },
  parallel: 6,
  turn: (each) =>
    actualTurn(via, {
      system: BOT_SKILL_REVIEWER_PROMPT,
      message: request(each),
      tools: [],
      maxTurns: 1,
      maxTokens: 4000,
    }),
  grade: (turn, each) => {
    const { miss } = judge(each, turn.answer);
    return [check('reviews as the case expects', miss === null, miss ?? undefined)];
  },
  show: (turn, each) => judge(each, turn.answer).said,
});
