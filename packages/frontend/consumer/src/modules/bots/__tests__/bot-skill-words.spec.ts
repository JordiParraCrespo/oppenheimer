import { describe, expect, it } from 'vitest';
import { skillProblem, skillsInUse } from '../bot-skill-words';

/**
 * What a skill has to say before it is sent. What breaks this: a save the API
 * refuses with nothing said of which part to mend, or a skill that can no
 * longer be edited because its name was reserved after it was saved.
 */
const WORDS = { name: 'Release notes', description: 'Writes the notes.', body: '1. List it.' };
const TEMPLATE = { name: 'its-name', description: 'Say it.', body: '1.' };
const of = (words: Partial<typeof WORDS>, savedName: string | null = null) =>
  skillProblem({ ...WORDS, ...words }, { savedName, template: TEMPLATE });

describe('skillProblem', () => {
  it('has nothing to say of a whole skill', () => expect(of({})).toBeNull());

  it.each(['name', 'description', 'body'] as const)(
    'misses the %s when it is empty, or still what a new skill starts with',
    (part) => {
      expect(of({ [part]: '' })).toEqual({ part, is: 'missing' });
      expect(of({ [part]: TEMPLATE[part] })).toEqual({ part, is: 'missing' });
    },
  );

  it.each([
    ['name', 32],
    ['description', 280],
    ['body', 10_000],
  ] as const)('counts what the %s has over its limit', (part, max) => {
    expect(of({ [part]: 'a'.repeat(max) })).toBeNull();
    expect(of({ [part]: 'a'.repeat(max + 2) })).toEqual({ part, is: 'tooLong', count: 2 });
  });

  it('says that a name leaves nothing to type after a slash', () => {
    expect(of({ name: 'リリース' })).toEqual({ part: 'name', is: 'unusable' });
  });

  it('refuses a name of Oppenheimer’s own, but for the skill that has it', () => {
    expect(of({ name: 'Recap' })).toEqual({ part: 'name', is: 'reserved', name: 'recap' });
    expect(of({ name: 'recap' }, 'recap')).toBeNull();
  });
});

describe('skillsInUse', () => {
  it('leaves out the archived ones', () => {
    const [used, put] = [{ archived: false }, { archived: true }];
    expect(skillsInUse([used, put])).toEqual([used]);
  });
});
