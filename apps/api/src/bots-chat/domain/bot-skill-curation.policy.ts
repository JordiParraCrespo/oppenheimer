import {
  BOT_SKILL_BODY_MAX,
  BOT_SKILL_DESCRIPTION_MAX,
  BOT_SKILL_NAME_PATTERN,
  type BotAuthor,
} from '@oppenheimer/shared';
import { estimateTokens } from './bot-history.policy';
import { jobAnswerObject, storableText } from './bot-job-answer.policy';
import { secretIn } from './bot-peer-message.policy';
import { promptText } from './bot-prompt-text.policy';

/**
 * The skill curator (from Hermes Agent's curator, issue #1342): while the
 * bot is idle, once a day at most, it archives the bot's own skills that went
 * unused and merges the ones that say the same thing, and never deletes one.
 * Only skills the bot wrote last and the person did not pin are its to
 * touch: the person's words stay theirs. Unused ones are found by rule;
 * duplicates by one tool-less call of the bot's own model, whose answer is
 * held to these rules again (`readCuration`).
 */

/** A skill as the curator reads it. */
export interface CurationSkill {
  name: string;
  description: string;
  body: string;
  source: BotAuthor;
  pinned: boolean;
  archivedAt: Date | null;
  lastUsedAt: Date | null;
  /** When the person last ran it as `/<name>`: such a skill is never archived as unused. */
  commandRunAt: Date | null;
  createdAt: Date;
  /** When its words were last written, by the person, the bot or the review: a save is a use. */
  updatedAt: Date;
}

/** One merge the curator answered: `into` takes the words, `from` is archived. */
export interface CurationMerge {
  into: string;
  from: string[];
  description: string;
  body: string;
  why: string;
}

/** The least time between two of a bot's curations. */
export const BOT_SKILL_CURATE_INTERVAL_MS = 24 * 60 * 60_000;

/** How long after a turn the curation runs: the bot is idle by then, or nearly. */
export const BOT_SKILL_CURATE_DELAY_MS = 30 * 60_000;

/**
 * A skill of the bot's not used, saved or fixed for this long is archived:
 * long enough that a task done once a month, or once a quarter, keeps its
 * skill between runs.
 */
export const BOT_SKILL_UNUSED_DAYS = 90;
export const BOT_SKILL_UNUSED_MS = BOT_SKILL_UNUSED_DAYS * 24 * 60 * 60_000;

/** The most merges one curation makes: a bad answer changes little. */
export const BOT_SKILL_MERGES_MAX = 3;

/** The most tokens of skill bodies one curation is sent; past it a skill is left out of the merges. */
export const BOT_SKILL_CURATE_SKILL_TOKENS = 24_000;

/** The curator's system prompt. Run with the bot's own provider, model and key, and no tools. */
export const BOT_SKILL_CURATOR_PROMPT = promptText('skills/job-curate.system', {
  skillDescriptionMax: String(BOT_SKILL_DESCRIPTION_MAX),
  skillBodyMax: String(BOT_SKILL_BODY_MAX),
  mergesMax: String(BOT_SKILL_MERGES_MAX),
});

/** The skills the curator may touch: the bot's own, in use, not pinned. */
export function curationCandidates<Skill extends CurationSkill>(skills: readonly Skill[]): Skill[] {
  return skills.filter((skill) => skill.source === 'bot' && !skill.pinned && !skill.archivedAt);
}

/**
 * Of the candidates, the ones to archive as unused: not used (by
 * `use_skill` or a command), saved or fixed for `BOT_SKILL_UNUSED_MS`. A skill
 * the person has run as `/<name>` is theirs to keep, and never archived here.
 */
export function unusedSkills<Skill extends CurationSkill>(
  candidates: readonly Skill[],
  now: Date,
): Skill[] {
  return candidates.filter(
    (skill) => !skill.commandRunAt && now.getTime() - lastTouched(skill) >= BOT_SKILL_UNUSED_MS,
  );
}

/** The latest of a skill's last use, its save and its last edit, in ms. */
function lastTouched(skill: CurationSkill): number {
  return Math.max(
    skill.lastUsedAt?.getTime() ?? 0,
    skill.createdAt.getTime(),
    skill.updatedAt.getTime(),
  );
}

/**
 * When the skill a merge keeps was last used: the latest use of every skill
 * merged into it (or its save, for one never used), so the merged skill is not
 * archived as unused for the merge's own sake.
 */
export function mergedUsedAt(skills: readonly CurationSkill[]): Date | null {
  return skills.length ? new Date(Math.max(...skills.map(lastTouched))) : null;
}

/** The candidates sent whole, by name, while `BOT_SKILL_CURATE_SKILL_TOKENS` lasts. */
export function mergeable(candidates: readonly CurationSkill[]): CurationSkill[] {
  const whole: CurationSkill[] = [];
  let spent = 0;
  for (const skill of [...candidates].sort((a, b) => a.name.localeCompare(b.name))) {
    spent += estimateTokens(skill.body);
    if (spent > BOT_SKILL_CURATE_SKILL_TOKENS) break;
    whole.push(skill);
  }
  return whole;
}

/**
 * The curator's message: the skills it may merge, whole, then every other
 * skill the bot has in use by name and why it is left, so it neither merges
 * them nor keeps a duplicate of one.
 */
export function composeCurationRequest(
  skills: readonly CurationSkill[],
  whole: readonly CurationSkill[],
): string {
  const mergeableNames = new Set(whole.map((skill) => skill.name));
  const others = skills
    .filter((skill) => !skill.archivedAt && !mergeableNames.has(skill.name))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((skill) =>
      promptText('skills/job-curate.other', {
        name: skill.name,
        why: skill.source !== 'bot' ? "the person's" : skill.pinned ? 'pinned' : 'too long',
        description: oneLine(skill.description),
      }),
    );
  return [
    '<skills_to_merge>',
    whole
      .map((skill) =>
        promptText('skills/job-curate.skill', {
          name: skill.name,
          description: oneLine(skill.description),
          body: skill.body,
        }),
      )
      .join('\n'),
    '</skills_to_merge>',
    '<other_skills>',
    others.length ? others.join('\n') : '(none)',
    '</other_skills>',
  ].join('\n');
}

/**
 * The merges of a curator's answer that the rules allow: each names skills
 * it was sent whole, at least two, none already in an earlier merge; its
 * description and body within a skill's limits, NUL taken out, and no
 * secret in them. At most `BOT_SKILL_MERGES_MAX`; an answer that is not
 * JSON is none.
 */
export function readCuration(answer: string, whole: readonly CurationSkill[]): CurationMerge[] {
  const parsed = jobAnswerObject(answer);
  if (!parsed || !Array.isArray(parsed.merges)) return [];
  const names = new Set(whole.map((skill) => skill.name));
  const taken = new Set<string>();
  const merges: CurationMerge[] = [];
  for (const raw of parsed.merges) {
    if (merges.length >= BOT_SKILL_MERGES_MAX) break;
    const merge = readMerge(raw);
    if (!merge) continue;
    const all = [merge.into, ...merge.from];
    if (!all.every((name) => names.has(name) && !taken.has(name))) continue;
    if (new Set(all).size !== all.length) continue;
    if (secretIn(`${merge.description}\n${merge.body}`)) continue;
    for (const name of all) taken.add(name);
    merges.push(merge);
  }
  return merges;
}

function readMerge(raw: unknown): CurationMerge | null {
  if (!raw || typeof raw !== 'object') return null;
  const merge = raw as Record<string, unknown>;
  const into = typeof merge.into === 'string' ? merge.into.trim() : '';
  const from = Array.isArray(merge.from)
    ? merge.from
        .filter((name): name is string => typeof name === 'string')
        .map((name) => name.trim())
    : [];
  const description =
    typeof merge.description === 'string' ? oneLine(storableText(merge.description)) : '';
  const body = typeof merge.body === 'string' ? storableText(merge.body).trim() : '';
  if (!BOT_SKILL_NAME_PATTERN.test(into) || from.length === 0) return null;
  if (!description || description.length > BOT_SKILL_DESCRIPTION_MAX) return null;
  if (!body || body.length > BOT_SKILL_BODY_MAX) return null;
  const why = typeof merge.why === 'string' ? oneLine(storableText(merge.why)) : '';
  return { into, from, description, body, why };
}

function oneLine(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}
