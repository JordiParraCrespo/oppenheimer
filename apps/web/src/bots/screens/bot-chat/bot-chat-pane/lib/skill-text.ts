import {
  type BotSkillProblem,
  type BotSkillWords,
  skillProblem,
} from '@oppenheimer/frontend-consumer';
import { BOT_SKILL_WORDS, botSkillNameOf } from '@oppenheimer/shared/schemas/bot-skill';
import { oneLine } from '@oppenheimer/shared/text';
import { sameText } from './file-drafts';

const TITLE = /^ {0,3}#(?:[ \t]+(.*))?$/;
const HEADING = /^ {0,3}#{1,6}(?:\s|$)/;
/** A line that starts something else than a sentence: a heading, a list, a quote or code. */
const BLOCK = /^ {0,3}(?:#{1,6}(?:\s|$)|[-*+]\s|\d+[.)]\s|>|```|~~~)/;

/** A skill's file: its name as the title, what it is for in the line under it, then its steps. */
export function skillText({ name, description, body }: BotSkillWords): string {
  return `# ${name}\n\n${oneLine(description)}\n\n${body}`;
}

export interface SkillTextRead extends BotSkillWords {
  /** The name as it was typed. */
  title: string;
  /** What stands under the title is a list, a quote or code, not a sentence. */
  startsWithSteps: boolean;
}

/** The file read back. A part that is not there is empty. */
export function readSkillText(text: string): SkillTextRead {
  const lines = text.replaceAll('\r\n', '\n').split('\n');
  let at = 0;
  const skipBlank = () => {
    while (at < lines.length && !lines[at]?.trim()) at += 1;
  };
  skipBlank();
  const heading = TITLE.exec(lines[at] ?? '');
  if (heading) at += 1;
  const title = heading?.[1]?.trim() ?? '';
  skipBlank();
  const start = at;
  if (lines[at] && !HEADING.test(lines[at] ?? '')) at += 1;
  while (at > start && lines[at]?.trim() && !BLOCK.test(lines[at] ?? '')) at += 1;
  return {
    startsWithSteps: BLOCK.test(lines[start] ?? ''),
    title,
    name: botSkillNameOf(title),
    description: oneLine(lines.slice(start, at).join(' ')),
    body: lines.slice(at).join('\n').trim(),
  };
}

/**
 * What to mend in a skill's file before it can be saved, from the top. Steps
 * that start right under the name are not what the skill is for, except where
 * that is how it was `saved`.
 */
export function skillTextProblem(
  text: string,
  { saved, template }: { saved: BotSkillWords | null; template: string },
): BotSkillProblem | null {
  const { title, description, body, startsWithSteps } = readSkillText(text);
  const start = readSkillText(template);
  const isSaved = saved !== null && description === oneLine(saved.description);
  return skillProblem(
    { name: title, description: startsWithSteps && !isSaved ? '' : description, body },
    { savedName: saved?.name ?? null, template: saved ? null : { ...start, name: start.title } },
  );
}

/** Whether two texts are one skill: blank lines around its parts, and how its name is typed, change nothing. */
export function sameSkillText(one: string, other: string): boolean {
  if (sameText(one, other)) return true;
  const [a, b] = [readSkillText(one), readSkillText(other)];
  const isWhole = Boolean(a.name && a.description && a.body);
  return isWhole && a.name === b.name && a.description === b.description && a.body === b.body;
}

/** The parts that read otherwise than what is saved. */
export function changedWords(text: string, saved: BotSkillWords): Partial<BotSkillWords> {
  const next = readSkillText(text);
  const now = readSkillText(skillText(saved));
  return Object.fromEntries(
    BOT_SKILL_WORDS.filter((part) => next[part] !== now[part]).map((part) => [part, next[part]]),
  );
}
