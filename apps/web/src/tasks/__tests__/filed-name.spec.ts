import { describe, expect, it } from 'vitest';
import { filedName } from '../screens/board/board-columns/lib/filed-name';

/** The quick add's hint names where the card goes, not a project it leaves. */
describe('filedName', () => {
  const web = { name: 'Web', isUnassigned: false };

  it('names the milestone over its project', () => {
    expect(filedName({ name: 'Launch' }, web)).toBe('Launch');
    expect(filedName(undefined, web)).toBe('Web');
  });

  it('names nothing for Unassigned, or before the project is read', () => {
    expect(filedName(undefined, { name: 'Unassigned', isUnassigned: true })).toBeNull();
    expect(filedName(undefined, undefined)).toBeNull();
  });
});
