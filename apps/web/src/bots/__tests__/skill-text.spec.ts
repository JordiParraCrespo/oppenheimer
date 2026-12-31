import { describe, expect, it } from 'vitest';
import {
  changedWords,
  readSkillText,
  sameSkillText,
  skillProblem,
  skillText,
} from '../screens/bot-chat/bot-chat-pane/lib/skill-text';

/**
 * A skill as one text. What breaks this: a skill that opens and saves as
 * something else, a part of it lost between the lines, or a save the API
 * refuses with nothing said of which line to mend.
 */

const SKILL = {
  name: 'release-notes',
  description: 'Writes the notes of a release',
  body: '## Steps\n\n1. List the merged work.\n2. Group it.',
};
const TEXT = skillText(SKILL);
const TEMPLATE = skillText({ name: 'its-name', description: 'Say it.', body: '## Steps\n\n1. ' });
const whole = { savedName: null, template: TEMPLATE };

describe('readSkillText', () => {
  it('reads back what a skill says', () => {
    expect(TEXT).toBe(
      '# release-notes\n\nWrites the notes of a release\n\n## Steps\n\n1. List the merged work.\n2. Group it.',
    );
    expect(readSkillText(TEXT)).toEqual({ ...SKILL, title: 'release-notes' });
  });

  it.each([
    [
      'a title typed as words',
      '# Release Notes\n\nSays.\n\nDo.',
      ['release-notes', 'Says.', 'Do.'],
    ],
    ['Windows line ends', '# a\r\n\r\nSays.\r\n\r\nDo.\r\nMore.', ['a', 'Says.', 'Do.\nMore.']],
    ['a description on two lines', '# a\nSays\n this.\n\nDo.', ['a', 'Says this.', 'Do.']],
    ['steps right under it', '# a\n\nSays.\n1. Do.', ['a', 'Says.', '1. Do.']],
    ['a description that starts as a list', '# a\n\n- Says.\n\nDo.', ['a', '- Says.', 'Do.']],
    ['no description', '# a\n\n## Steps\n1. Do.', ['a', '', '## Steps\n1. Do.']],
    ['no title', 'Says.\n\nDo.', ['', 'Says.', 'Do.']],
    ['a title with no words', '#\n\nSays.\n\nDo.', ['', 'Says.', 'Do.']],
    ['nothing', '\n\n', ['', '', '']],
  ])('takes %s', (_, text, [name, description, body]) => {
    expect(readSkillText(text)).toMatchObject({ name, description, body });
  });
});

describe('skillProblem', () => {
  it('lets a whole skill be saved', () => expect(skillProblem(TEXT, whole)).toBeNull());

  it.each([
    ['name', { ...SKILL, name: '' }],
    ['name', { ...SKILL, name: 'its-name' }],
    ['description', { ...SKILL, description: '' }],
    ['description', { ...SKILL, description: 'Say it.' }],
    ['body', { ...SKILL, body: '' }],
    ['body', { ...SKILL, body: '## Steps\n\n1. ' }],
  ])('asks for the %s when it is not there, or still the template', (part, words) => {
    expect(skillProblem(skillText(words), whole)).toEqual({ part, is: 'missing' });
  });

  it.each([
    ['name', 32],
    ['description', 280],
    ['body', 10_000],
  ] as const)('counts what the %s has over its limit', (part, max) => {
    const of = (length: number) => skillText({ ...SKILL, [part]: 'a'.repeat(length) });
    expect(skillProblem(of(max), whole)).toBeNull();
    expect(skillProblem(of(max + 2), whole)).toEqual({ part, is: 'tooLong', count: 2 });
  });

  it('refuses a name of Oppenheimer, but for the skill that has it', () => {
    const text = skillText({ ...SKILL, name: 'recap' });
    expect(skillProblem(text, whole)).toEqual({ part: 'name', is: 'reserved', name: 'recap' });
    expect(skillProblem(text, { savedName: 'recap', template: null })).toBeNull();
  });
});

describe('sameSkillText and changedWords', () => {
  it('sees no change in blank lines, nor in how the name is typed', () => {
    expect(sameSkillText(TEXT, `\n# Release notes\n${TEXT.slice(16)}\n\n`)).toBe(true);
  });

  it('sees a change in a part, and in a text that is not a whole skill', () => {
    expect(sameSkillText(TEXT, `${TEXT} More.`)).toBe(false);
    expect(sameSkillText('# a', '# a\n')).toBe(false);
  });

  it('names only the parts that changed', () => {
    expect(changedWords(TEXT, SKILL)).toEqual({});
    expect(changedWords(TEXT.replace('Group it', 'Sort it'), SKILL)).toEqual({
      body: '## Steps\n\n1. List the merged work.\n2. Sort it.',
    });
    expect(changedWords(TEXT.replace('release-', 'my-'), SKILL)).toEqual({ name: 'my-notes' });
  });
});
