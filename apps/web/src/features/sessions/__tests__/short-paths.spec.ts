import { describe, expect, it } from 'vitest';
import { insideTree, shortPaths } from '../lib/short-paths';

const SESSION = '/home/me/oppenheimer/acc_1/ws_1/sessions.noindex/crisp-lantern-ia1q42';
const TREE = `${SESSION}/shop`;

describe('shortPaths', () => {
  // Breaks if a changed file is named by its folder on the host.
  it('reads a path from its worktree', () => {
    expect(shortPaths([`${TREE}/apps/web/a.ts`, `${TREE}/packages/b.ts`])).toEqual([
      'apps/web/a.ts',
      'packages/b.ts',
    ]);
    expect(shortPaths([`${TREE}/apps/web/a.ts`])).toEqual(['apps/web/a.ts']);
  });

  // Breaks if one file name in two repositories reads as the same file.
  it('names the checkout when the turn changed more than one', () => {
    expect(shortPaths([`${TREE}/README.md`, `${SESSION}/docs/README.md`])).toEqual([
      'shop/README.md',
      'docs/README.md',
    ]);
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
  // Breaks if a file the agent keeps for itself reads as one of the project's.
  it('leaves a path outside a checkout whole, one under a folder named by an id too', () => {
    const scratch = '/tmp/claude-0/0c9f6a51-3f55-4a0b-9d3e-2f1b6c7d8e9f/scratchpad/n.md';
    expect(insideTree(scratch)).toBe(scratch);
    expect(insideTree(TREE)).toBe(TREE);
    expect(insideTree(`${SESSION}/README.md`)).toBe(`${SESSION}/README.md`);
  });
});
