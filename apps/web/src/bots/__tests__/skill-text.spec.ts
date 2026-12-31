import { describe, expect, it } from 'vitest';
import {
  changedWords,
  readSkillText,
  sameSkillText,
  skillText,
  skillTextProblem,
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

describe('readSkillText', () => {
  it('reads back what a skill says', () => {
    expect(TEXT).toBe(
      '# release-notes\n\nWrites the notes of a release\n\n## Steps\n\n1. List the merged work.\n2. Group it.',
    );
    expect(readSkillText(TEXT)).toEqual({
      ...SKILL,
      title: 'release-notes',
      startsWithSteps: false,
    });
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
    ['a list right under it', '# a\n\nSays.\n- Do.', ['a', 'Says.', '- Do.']],
    ['a quote right under it', '# a\n\nSays.\n> Do.', ['a', 'Says.', '> Do.']],
    ['code right under it', '# a\n\nSays.\n```\nDo.\n```', ['a', 'Says.', '```\nDo.\n```']],
    ['an accent in the title', '# Publicación\n\nSays.\n\nDo.', ['publicacion', 'Says.', 'Do.']],
    ['a description that starts as a list', '# a\n\n- Says.\n\nDo.', ['a', '- Says.', 'Do.']],
    ['no description', '# a\n\n## Steps\n1. Do.', ['a', '', '## Steps\n1. Do.']],
    ['no title', 'Says.\n\nDo.', ['', 'Says.', 'Do.']],
    ['a title with no words', '#\n\nSays.\n\nDo.', ['', 'Says.', 'Do.']],
    ['nothing', '\n\n', ['', '', '']],
  ])('takes %s', (_, text, [name, description, body]) => {
    expect(readSkillText(text)).toMatchObject({ name, description, body });
  });
});

describe('skillTextProblem', () => {
  const of = (text: string) => skillTextProblem(text, { saved: null, template: TEMPLATE });

  it('asks for each part from the top, and lets a whole skill be saved', () => {
    expect(of(TEMPLATE)).toEqual({ part: 'name', is: 'missing' });
    expect(of(TEMPLATE.replace('its-name', 'notes'))).toMatchObject({ part: 'description' });
    expect(of(TEXT.replace(SKILL.body, ''))).toEqual({ part: 'body', is: 'missing' });
    expect(of(TEXT)).toBeNull();
  });

  // What breaks this: the first step saved as what the skill is for.
  it.each(['1. Build.', '- Build.', '> Build.', '```\nBuild.\n```'])(
    'asks what the skill is for when %j is under the name',
    (steps) => {
      const text = `# deploy\n\n${steps}\n\nShip.`;
      expect(of(text)).toEqual({ part: 'description', is: 'missing' });
    },
  );

  it('leaves a skill that was saved like that alone', () => {
    const saved = { ...SKILL, name: 'recap', description: '- Writes.' };
    expect(skillTextProblem(skillText(saved), { saved, template: TEMPLATE })).toBeNull();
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

  it('keeps a description of several paragraphs apart from the steps', () => {
    const saved = { ...SKILL, description: 'Writes.\n\nThe notes.' };
    expect(readSkillText(skillText(saved))).toMatchObject({
      description: 'Writes. The notes.',
      body: SKILL.body,
    });
    expect(changedWords(skillText(saved), saved)).toEqual({});
  });

  it('names only the parts that changed', () => {
    expect(changedWords(TEXT, SKILL)).toEqual({});
    expect(changedWords(TEXT.replace('Group it', 'Sort it'), SKILL)).toEqual({
      body: '## Steps\n\n1. List the merged work.\n2. Sort it.',
    });
    expect(changedWords(TEXT.replace('release-', 'my-'), SKILL)).toEqual({ name: 'my-notes' });
  });
});
