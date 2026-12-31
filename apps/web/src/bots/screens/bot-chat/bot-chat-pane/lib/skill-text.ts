import {
  BOT_SKILL_BODY_MAX,
  BOT_SKILL_DESCRIPTION_MAX,
  BOT_SKILL_NAME_MAX,
  BOT_SKILL_RESERVED_NAMES,
  botSkillNameOf,
} from '@oppenheimer/shared/schemas/bot-skill';
import { sameText } from './file-drafts';

/** What a skill's file holds: its name as the title, what it is for in the line under it, then its steps. */
export interface SkillWords {
  name: string;
  description: string;
  body: string;
}

const TITLE = /^ {0,3}#(?:[ \t]+(.*))?$/;
const HEADING = /^ {0,3}#{1,6}(?:\s|$)/;
/** A line that starts something else than a sentence: a heading, a list, a quote or code. */
const BLOCK = /^ {0,3}(?:#{1,6}(?:\s|$)|[-*+]\s|\d+[.)]\s|>|```|~~~)/;

const oneLine = (text: string) => text.trim().replace(/\s+/g, ' ');

export function skillText({ name, description, body }: SkillWords): string {
  return `# ${name}\n\n${oneLine(description)}\n\n${body}`;
}

/** The file read back. A part that is not there is empty. `title` is the name as it was typed. */
export function readSkillText(text: string): SkillWords & { title: string } {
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
    title,
    name: botSkillNameOf(title),
    description: oneLine(lines.slice(start, at).join(' ')),
    body: lines.slice(at).join('\n').trim(),
  };
}

/** Why a skill's file cannot be saved as it is. */
export type SkillProblem =
  | { part: 'name' | 'description' | 'body'; is: 'missing' }
  | { part: 'name'; is: 'reserved'; name: string }
  | { part: 'name' | 'description' | 'body'; is: 'tooLong'; count: number };

/**
 * The first thing to mend, from the top; null once it can be saved. A part that
 * still says what a new file starts with (`template`) is missing. `savedName`
 * is the one it has, which it may keep though it is reserved since.
 */
export function skillProblem(
  text: string,
  { savedName, template }: { savedName: string | null; template: string | null },
): SkillProblem | null {
  const { title, name, description, body } = readSkillText(text);
  const start = template === null ? null : readSkillText(template);
  const parts = [
    { part: 'name', says: name, length: title.length, max: BOT_SKILL_NAME_MAX },
    {
      part: 'description',
      says: description,
      length: description.length,
      max: BOT_SKILL_DESCRIPTION_MAX,
    },
    { part: 'body', says: body, length: body.length, max: BOT_SKILL_BODY_MAX },
  ] as const;
  for (const { part, says, length, max } of parts) {
    if (!says || says === start?.[part]) return { part, is: 'missing' };
    if (length > max) return { part, is: 'tooLong', count: length - max };
    const isReserved = (BOT_SKILL_RESERVED_NAMES as readonly string[]).includes(name);
    if (part === 'name' && isReserved && name !== savedName) return { part, is: 'reserved', name };
  }
  return null;
}

/** Whether two texts are one skill: blank lines around its parts, and how its name is typed, change nothing. */
export function sameSkillText(one: string, other: string): boolean {
  if (sameText(one, other)) return true;
  const [a, b] = [readSkillText(one), readSkillText(other)];
  const isWhole = Boolean(a.name && a.description && a.body);
  return isWhole && a.name === b.name && a.description === b.description && a.body === b.body;
}

/** The parts that read otherwise than what is saved. */
export function changedWords(text: string, saved: SkillWords): Partial<SkillWords> {
  const next = readSkillText(text);
  const now = readSkillText(skillText(saved));
  return Object.fromEntries(
    (['name', 'description', 'body'] as const)
      .filter((part) => next[part] !== now[part])
      .map((part) => [part, next[part]]),
  );
}
