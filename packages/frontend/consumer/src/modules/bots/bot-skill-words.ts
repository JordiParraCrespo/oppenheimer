import {
  BOT_SKILL_BODY_MAX,
  BOT_SKILL_DESCRIPTION_MAX,
  BOT_SKILL_NAME_MAX,
  BOT_SKILL_RESERVED_NAMES,
  type BotSkillWord,
  botSkillNameOf,
} from '@oppenheimer/shared/schemas/bot-skill';

/** What a skill says: its name, what it is for, and its steps. */
export type BotSkillWords = Record<BotSkillWord, string>;

/** Why a skill cannot be saved with the words it has. */
export type BotSkillProblem =
  | { part: BotSkillWord; is: 'missing' }
  | { part: 'name'; is: 'unusable' }
  | { part: 'name'; is: 'reserved'; name: string }
  | { part: BotSkillWord; is: 'tooLong'; count: number };

/** The skills the bot has in use; an archived one is put away. */
export function skillsInUse<Skill extends { archived?: boolean }>(
  skills: readonly Skill[],
): Skill[] {
  return skills.filter((skill) => !skill.archived);
}

/**
 * The first thing to mend before a skill can be saved, null when nothing is.
 * `name` is as it was typed. A part that still says what a new skill starts
 * with (`template`) is missing. A name reserved since it was saved may stay.
 */
export function skillProblem(
  words: BotSkillWords,
  { savedName, template }: { savedName: string | null; template: BotSkillWords | null },
): BotSkillProblem | null {
  const missing = (part: BotSkillWord) => !words[part] || words[part] === template?.[part];
  const over = (part: BotSkillWord, max: number): BotSkillProblem | null => {
    const count = words[part].length - max;
    return count > 0 ? { part, is: 'tooLong', count } : null;
  };

  if (missing('name')) return { part: 'name', is: 'missing' };
  const name = botSkillNameOf(words.name);
  if (!name) return { part: 'name', is: 'unusable' };
  const isReserved = (BOT_SKILL_RESERVED_NAMES as readonly string[]).includes(name);
  if (isReserved && name !== savedName) return { part: 'name', is: 'reserved', name };
  const longName = over('name', BOT_SKILL_NAME_MAX);
  if (longName) return longName;

  if (missing('description')) return { part: 'description', is: 'missing' };
  const longDescription = over('description', BOT_SKILL_DESCRIPTION_MAX);
  if (longDescription) return longDescription;

  if (missing('body')) return { part: 'body', is: 'missing' };
  return over('body', BOT_SKILL_BODY_MAX);
}
