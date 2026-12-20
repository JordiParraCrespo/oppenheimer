import { userActor } from '../domain/bot.types';
import { installedSkillAuthor, parseGithubFolderAddress } from '../domain/installed-skill.policy';

/**
 * Who an edit to an installed skill is written as, and which GitHub
 * addresses name a folder to install. A bot edit that took an installed skill
 * as its own would let it change the skill unasked from then on; an address
 * read too loosely would install from another host or out of the folder.
 */
describe('installedSkillAuthor', () => {
  it('keeps an installed skill the person’s when the bot edits it', () => {
    expect(installedSkillAuthor({ installedById: 'owner-1' }, { kind: 'bot' })).toEqual(
      userActor('owner-1'),
    );
  });

  it('leaves a skill written here, and a person’s own edit, as they are', () => {
    expect(installedSkillAuthor(null, { kind: 'bot' })).toEqual({ kind: 'bot' });
    expect(installedSkillAuthor({ installedById: 'owner-1' }, userActor('u-2'))).toEqual(
      userActor('u-2'),
    );
  });
});

describe('parseGithubFolderAddress', () => {
  it.each([
    [
      'https://github.com/anthropics/skills',
      { owner: 'anthropics', repo: 'skills', ref: null, path: '' },
    ],
    [
      'https://github.com/anthropics/skills/tree/main/skills/pdf',
      { owner: 'anthropics', repo: 'skills', ref: 'main', path: 'skills/pdf' },
    ],
    [
      'https://github.com/a/b/blob/v1.2/tools/x/SKILL.md',
      { owner: 'a', repo: 'b', ref: 'v1.2', path: 'tools/x' },
    ],
    ['https://github.com/a/b.git', { owner: 'a', repo: 'b', ref: null, path: '' }],
    [
      '  https://www.github.com/a/b/tree/abc123  ',
      { owner: 'a', repo: 'b', ref: 'abc123', path: '' },
    ],
  ])('reads %s', (address, expected) => {
    expect(parseGithubFolderAddress(address)).toEqual(expected);
  });

  it.each([
    'http://github.com/a/b',
    'https://gitlab.com/a/b',
    'https://github.com.evil.example/a/b',
    'https://github.com/a',
    'https://github.com/a/b/issues/1',
    'https://github.com/a/b/blob/main/README.md',
    'https://github.com/a/b/tree/main/x%0Ay',
    'https://github.com/a/b/tree/main/%E0%A4%A',
    'not a url',
  ])('refuses %s', (address) => {
    expect(parseGithubFolderAddress(address)).toBeNull();
  });
});
