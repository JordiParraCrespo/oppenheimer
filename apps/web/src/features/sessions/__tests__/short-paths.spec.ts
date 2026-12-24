import { describe, expect, it } from 'vitest';
import { insideTree, shortPaths } from '../lib/short-paths';

const TREE = '/home/me/oppenheimer/7b48f9a8-ba90-4e53-a50f-7566026b9dc6';

describe('shortPaths', () => {
  // Breaks if a changed file is named by its folder on the host.
  it('reads a path from its worktree', () => {
    expect(shortPaths([`${TREE}/apps/web/a.ts`, `${TREE}/packages/b.ts`])).toEqual([
      'apps/web/a.ts',
      'packages/b.ts',
    ]);
    expect(shortPaths([`${TREE}/apps/web/a.ts`])).toEqual(['apps/web/a.ts']);
  });

  it('reads paths outside a worktree from the last folder they share', () => {
    expect(shortPaths(['/home/me/api/src/a.ts', '/home/me/api/b.ts'])).toEqual([
      'api/src/a.ts',
      'api/b.ts',
    ]);
    expect(shortPaths(['/etc/hosts', '/home/me/b.ts'])).toEqual(['etc/hosts', 'home/me/b.ts']);
  });

  // Breaks if a file outside the worktree reads as one inside it.
  it('leaves relative paths alone, and an absolute one beside them whole', () => {
    expect(shortPaths(['apps/a.ts', 'apps/b.ts'])).toEqual(['apps/a.ts', 'apps/b.ts']);
    expect(shortPaths([`${TREE}/a.ts`, '/etc/hosts'])).toEqual(['a.ts', '/etc/hosts']);
    expect(shortPaths([])).toEqual([]);
  });
});

describe('insideTree', () => {
  it('starts at the worktree, not at a folder inside it that is named by an id too', () => {
    const id = '0c9f6a51-3f55-4a0b-9d3e-2f1b6c7d8e9f';
    expect(insideTree(`${TREE}/fixtures/${id}/a.json`)).toBe(`fixtures/${id}/a.json`);
    expect(insideTree(TREE)).toBe(TREE);
  });
});
