import {
  BOT_SKILL_BODY_MAX,
  BOT_SKILL_DESCRIPTION_MAX,
  BOT_SKILL_NAME_MAX,
  BOT_SKILL_NAME_PATTERN,
  type BotAuthor,
  type BotMessageRole,
} from '@oppenheimer/shared';
import { estimateTokens } from './bot-history.policy';
import { secretIn } from './bot-peer-message.policy';
import { promptText } from './bot-prompt-text.policy';
import {
  BOT_SKILL_NUDGE_AFTER_STEPS,
  isOppenheimersSkillName,
  patchSkillBody,
  skillChangeAllowed,
} from './bot-skill-learning.policy';

/**
 * The skill review (from Hermes Agent's background review, issue #1342):
 * after a turn with real work, a second call of the bot's own model, with no
 * tools and off the conversation, rereads it and answers one change to the
 * bot's skills or none. The order it is told (fix the skill followed, then
 * extend one, then save one) is the prompt's; what it may never do (change
 * the person's skill or Oppenheimer's, hold a secret, a second change) is
 * held again here, so an answer that ignores the prompt changes nothing.
 */

/** A skill as the review reads it: the bot's own rows, never a built-in. */
export interface SkillReviewSkill {
  name: string;
  description: string;
  body: string;
  /** Who wrote it last: the review changes only the bot's. */
  source: BotAuthor;
}

/** One tool call of a turn, as the review reads it. */
export interface SkillReviewStep {
  name: string;
  input: unknown;
  isError: boolean;
}

/** A message of the conversation the review rereads, oldest first. */
export interface SkillReviewMessage {
  role: BotMessageRole;
  turnId: string | null;
  content: string;
  steps: readonly SkillReviewStep[];
  createdAt: Date;
}

/** What the review's answer says to change. */
export type SkillReviewPlan =
  | { action: 'patch'; skill: string; oldText: string; newText: string; why: string }
  | { action: 'save'; skill: string; description: string; body: string; why: string };

/** A plan the bot's skills as they are now can take, as the write it becomes. */
export type SkillReviewChange =
  | { kind: 'patch'; skill: string; body: string }
  | { kind: 'save'; skill: string; description: string; body: string };

/** Why a plan changes nothing: logged, never told to anyone. */
export type SkillReviewRefusal =
  | 'theirs'
  | 'oppenheimers'
  | 'missing'
  | 'taken'
  | 'secret'
  | 'patch_absent'
  | 'patch_ambiguous'
  | 'patch_empty'
  | 'patch_too_long';

/** The most tokens of conversation a review reads, newest kept. */
export const BOT_SKILL_REVIEW_TRANSCRIPT_TOKENS = 16_000;

/** The most messages a review reads before the budget decides. */
export const BOT_SKILL_REVIEW_READ_MAX = 200;

/**
 * The most tokens of skill bodies a review is sent: the skills the
 * conversation used first, whole, then the rest in name order while they
 * fit; past it a skill is its name and when to use it. Fifty skills of
 * 10,000 characters would otherwise be some 125k tokens a review.
 */
export const BOT_SKILL_REVIEW_SKILL_TOKENS = 12_000;

/**
 * How long a review waits after its turn: a newer turn of the conversation
 * that ends meanwhile is reviewed instead, with this one in view, so a chat
 * of quick turns pays one review when it goes quiet, not one a turn.
 */
export const BOT_SKILL_REVIEW_DELAY_MS = 5 * 60_000;

/**
 * The least time between two of a bot's reviews, unless the turn follows
 * one that used a skill: the person correcting a skill's work is never
 * waited out.
 */
export const BOT_SKILL_REVIEW_INTERVAL_MS = 30 * 60_000;

/** What the owner lets the review do: the skill tools set to Allow. */
export interface SkillReviewAllowed {
  save: boolean;
  patch: boolean;
}

/** How much of a call's input the review reads: the command, not the file it wrote. */
const STEP_INPUT_MAX = 400;

/** The tools that change a skill: a turn that called one already did the review's work. */
const SKILL_WRITE_TOOLS: ReadonlySet<string> = new Set([
  'save_skill',
  'patch_skill',
  'delete_skill',
]);

/**
 * The reviewer's system prompt. Run with the bot's own provider, model and
 * key, and no tools; its answer is read by `readSkillReview`.
 */
export const BOT_SKILL_REVIEWER_PROMPT = promptText('skills/job-review.system', {
  skillNameMax: String(BOT_SKILL_NAME_MAX),
  skillDescriptionMax: String(BOT_SKILL_DESCRIPTION_MAX),
  skillBodyMax: String(BOT_SKILL_BODY_MAX),
});

/**
 * The names of the skills the conversation used: each `use_skill` call that
 * answered, and each `/<name>` a person opened a turn with that names one
 * of the bot's skills.
 */
export function skillsUsed(
  messages: readonly SkillReviewMessage[],
  skillNames: readonly string[],
): string[] {
  const used = new Set<string>();
  for (const message of messages) {
    for (const step of message.steps) {
      const name = stepSkillName(step);
      if (step.name === 'use_skill' && !step.isError && name) used.add(name);
    }
    const command =
      message.role === 'user' ? /^\/([a-z0-9][a-z0-9-]*)/.exec(message.content) : null;
    if (command && skillNames.includes(command[1])) used.add(command[1]);
  }
  return [...used].sort();
}

/**
 * Whether the turn that just ended is worth a review, decided on the
 * conversation as the job reads it, and when the bot's last review ran. A
 * turn with real work is one of `BOT_SKILL_NUDGE_AFTER_STEPS` tool calls or
 * more, the count the bot's own reminder to save uses. A turn that used a
 * skill, or follows one that did, is reviewed whatever its size, words alone
 * included: the person correcting how a skill's work was done is the
 * strongest signal there is, and it comes in the turn after. Not reviewed: a
 * turn a newer one of the conversation has followed (that one's review reads
 * both); a turn that already saved, fixed or deleted a skill (the bot did
 * the review's work, or the person asked for exactly that); and, inside
 * `BOT_SKILL_REVIEW_INTERVAL_MS` of the last review, any turn but one that
 * used a skill or follows one that did.
 */
export function shouldReviewSkills(
  messages: readonly SkillReviewMessage[],
  turnId: string,
  skillNames: readonly string[],
  lastReviewAt: Date | null,
  now: Date,
): boolean {
  const order = turnOrder(messages);
  const at = order.lastIndexOf(turnId);
  if (at === -1 || at !== order.length - 1) return false;
  const own = messages.filter((message) => message.turnId === turnId);
  const steps = own.flatMap((message) => message.steps);
  if (steps.some((step) => SKILL_WRITE_TOOLS.has(step.name))) return false;
  const recent = new Set(order.slice(Math.max(0, at - 1), at + 1));
  const window = messages.filter((message) => message.turnId && recent.has(message.turnId));
  if (skillsUsed(window, skillNames).length > 0) return true;
  const spaced =
    !lastReviewAt || now.getTime() - lastReviewAt.getTime() >= BOT_SKILL_REVIEW_INTERVAL_MS;
  return spaced && steps.length >= BOT_SKILL_NUDGE_AFTER_STEPS;
}

function turnOrder(messages: readonly SkillReviewMessage[]): string[] {
  const order: string[] = [];
  for (const message of messages) {
    if (message.turnId && order[order.length - 1] !== message.turnId) order.push(message.turnId);
  }
  return order;
}

/**
 * The review's message: what the owner lets it do, the bot's skills,
 * Oppenheimer's names, the skills the conversation used, and the
 * conversation with its tool calls, each fenced as data. Skills are listed
 * by name; the ones used come whole, then the rest while
 * `BOT_SKILL_REVIEW_SKILL_TOKENS` lasts, and past it a skill is its name and
 * when to use it, which the review may not patch (it cannot quote a body it
 * was not sent).
 */
export function composeSkillReviewRequest(input: {
  skills: readonly SkillReviewSkill[];
  builtIns: readonly string[];
  used: readonly string[];
  allowed: SkillReviewAllowed;
  messages: readonly SkillReviewMessage[];
}): string {
  const whole = wholeSkills(input.skills, input.used);
  const skills = [...input.skills]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((skill) =>
      promptText(
        whole.has(skill.name) ? 'skills/job-review.skill' : 'skills/job-review.skill-short',
        {
          name: skill.name,
          writtenBy: skill.source === 'bot' ? 'yours' : "the person's",
          description: oneLine(skill.description),
          body: skill.body,
        },
      ),
    );
  return [
    promptText(allowedFragment(input.allowed)),
    '<skills>',
    skills.length ? skills.join('\n') : '(none)',
    '</skills>',
    '<oppenheimers_skills>',
    input.builtIns.length ? [...input.builtIns].sort().join(', ') : '(none)',
    '</oppenheimers_skills>',
    '<skills_used>',
    input.used.length ? input.used.join(', ') : '(none)',
    '</skills_used>',
    '<latest_messages>',
    reviewTranscript(input.messages) || '(none)',
    '</latest_messages>',
  ].join('\n');
}

/** The skills the request sends whole: those used, then the rest by name while the budget lasts. */
function wholeSkills(skills: readonly SkillReviewSkill[], used: readonly string[]): Set<string> {
  const order = [...skills].sort(
    (a, b) =>
      Number(used.includes(b.name)) - Number(used.includes(a.name)) || a.name.localeCompare(b.name),
  );
  const whole = new Set<string>();
  let spent = 0;
  for (const skill of order) {
    spent += estimateTokens(skill.body);
    if (spent > BOT_SKILL_REVIEW_SKILL_TOKENS && !used.includes(skill.name)) break;
    whole.add(skill.name);
  }
  return whole;
}

function allowedFragment(
  allowed: SkillReviewAllowed,
):
  | 'skills/job-review.allowed-both'
  | 'skills/job-review.allowed-patch'
  | 'skills/job-review.allowed-save' {
  if (allowed.save && allowed.patch) return 'skills/job-review.allowed-both';
  return allowed.patch ? 'skills/job-review.allowed-patch' : 'skills/job-review.allowed-save';
}

const SPEAKERS: Partial<Record<BotMessageRole, string>> = {
  user: 'person',
  assistant: 'bot',
  activity: 'bot',
  event: 'oppenheimer',
};

/**
 * The newest messages that fit `BOT_SKILL_REVIEW_TRANSCRIPT_TOKENS`, oldest
 * first, each tool call a line under its message: what was done is in the
 * calls, so the review reads them, each input cut to a few hundred
 * characters.
 */
export function reviewTranscript(messages: readonly SkillReviewMessage[]): string {
  const blocks: string[] = [];
  let used = 0;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    const speaker = SPEAKERS[message.role];
    if (!speaker) continue;
    const lines: string[] = [];
    if (message.content.trim()) lines.push(`${speaker}: ${message.content.trim()}`);
    for (const step of message.steps) {
      const failed = step.isError ? ' (failed)' : '';
      lines.push(`  - called ${step.name}${failed} ${cut(stepInput(step.input), STEP_INPUT_MAX)}`);
    }
    if (lines.length === 0) continue;
    const block = lines.join('\n');
    used += estimateTokens(block);
    if (used > BOT_SKILL_REVIEW_TRANSCRIPT_TOKENS) break;
    blocks.push(block);
  }
  return blocks.reverse().join('\n\n');
}

/**
 * What a review's answer says to change, or null for nothing: `none`, an
 * answer that is not JSON, an action it does not know, or a field missing,
 * of the wrong kind or past the skill's limits. Read whole, then between
 * its first fence and its last (a skill's body can hold a fence of its own),
 * then from its first brace to its last. NUL bytes are taken out of what is
 * written: Postgres refuses them, and a refused write would retry the paid
 * call.
 */
export function readSkillReview(answer: string): SkillReviewPlan | null {
  const parsed = parseAnswer(answer);
  if (!parsed) return null;
  const skill = typeof parsed.skill === 'string' ? parsed.skill.trim() : '';
  const why = typeof parsed.why === 'string' ? oneLine(storable(parsed.why)) : '';
  if (parsed.action === 'patch') {
    if (!BOT_SKILL_NAME_PATTERN.test(skill)) return null;
    if (typeof parsed.old_text !== 'string' || typeof parsed.new_text !== 'string') return null;
    const oldText = parsed.old_text;
    const newText = storable(parsed.new_text);
    if (!oldText || oldText.length > BOT_SKILL_BODY_MAX) return null;
    if (newText.length > BOT_SKILL_BODY_MAX) return null;
    return { action: 'patch', skill, oldText, newText, why };
  }
  if (parsed.action === 'save') {
    if (!BOT_SKILL_NAME_PATTERN.test(skill)) return null;
    const description =
      typeof parsed.description === 'string' ? oneLine(storable(parsed.description)) : '';
    const body = typeof parsed.body === 'string' ? storable(parsed.body).trim() : '';
    if (!description || description.length > BOT_SKILL_DESCRIPTION_MAX) return null;
    if (!body || body.length > BOT_SKILL_BODY_MAX) return null;
    return { action: 'save', skill, description, body, why };
  }
  return null;
}

/**
 * The write a plan becomes against the bot's skills as they are now, or why
 * it changes nothing. The review changes only a skill the bot wrote last: a
 * person's skill is theirs, and nobody in the conversation is there to say
 * they asked (the bot asks them in the chat, where `skillChangeAllowed`
 * reads their answer). A save takes a name no skill holds and none of
 * Oppenheimer's; an existing skill is changed with a patch. Text that holds
 * a secret is never written (`secretIn`).
 */
export function skillReviewChange(
  plan: SkillReviewPlan,
  skills: readonly SkillReviewSkill[],
): { ok: true; change: SkillReviewChange } | { ok: false; reason: SkillReviewRefusal } {
  const existing = skills.find((skill) => skill.name === plan.skill);
  if (isOppenheimersSkillName(plan.skill, existing !== undefined)) {
    return { ok: false, reason: 'oppenheimers' };
  }
  // Nobody is there to say they asked: the review never acts for the person.
  const ours = existing && skillChangeAllowed({ source: existing.source, askedByPerson: false });
  if (plan.action === 'save') {
    if (existing) return { ok: false, reason: ours ? 'taken' : 'theirs' };
    if (secretIn(`${plan.description}\n${plan.body}`)) return { ok: false, reason: 'secret' };
    return {
      ok: true,
      change: { kind: 'save', skill: plan.skill, description: plan.description, body: plan.body },
    };
  }
  if (!existing) return { ok: false, reason: 'missing' };
  if (!ours) return { ok: false, reason: 'theirs' };
  if (secretIn(plan.newText)) return { ok: false, reason: 'secret' };
  const patch = patchSkillBody(existing.body, plan.oldText, plan.newText);
  if (!patch.ok) return { ok: false, reason: `patch_${patch.reason}` };
  return { ok: true, change: { kind: 'patch', skill: existing.name, body: patch.body } };
}

/**
 * Whether a refused review is final: the provider refused the request for
 * itself (past the model's context, its content) or for the account (a spent
 * quota, a refused key), which the same request asked again only pays for.
 */
export function isFinalRefusal(failure: string | null): boolean {
  return failure !== null && FINAL_REFUSALS.has(failure);
}

const FINAL_REFUSALS: ReadonlySet<string> = new Set([
  'context',
  'refused',
  'usage_limit',
  'credential',
]);

function stepSkillName(step: SkillReviewStep): string | null {
  const input = step.input;
  if (!input || typeof input !== 'object') return null;
  const name = (input as Record<string, unknown>).name;
  return typeof name === 'string' ? name : null;
}

function stepInput(input: unknown): string {
  if (input === undefined || input === null) return '';
  try {
    return oneLine(JSON.stringify(input));
  } catch {
    return '';
  }
}

function parseAnswer(answer: string): Record<string, unknown> | null {
  const whole = answer.trim();
  const candidates = [whole];
  const open = /```(?:json)?[^\S\n]*\n?/.exec(whole);
  const close = whole.lastIndexOf('```');
  if (open && close > open.index) candidates.push(whole.slice(open.index + open[0].length, close));
  const first = whole.indexOf('{');
  const last = whole.lastIndexOf('}');
  if (first !== -1 && last > first) candidates.push(whole.slice(first, last + 1));
  for (const candidate of candidates) {
    try {
      const parsed: unknown = JSON.parse(candidate.trim());
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // The next candidate.
    }
  }
  return null;
}

/** Text as Postgres keeps it: no NUL. */
function storable(text: string): string {
  return text.replaceAll('\u0000', '');
}

/** At most `max` code points, never half of one. */
function cut(text: string, max: number): string {
  const points = Array.from(text);
  return points.length > max ? `${points.slice(0, max).join('')}…` : text;
}

function oneLine(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}
