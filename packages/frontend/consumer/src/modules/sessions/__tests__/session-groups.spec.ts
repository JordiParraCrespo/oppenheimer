import { describe, expect, it } from 'vitest';
import { projectEntity, sessionCheckout, sessionEntity } from '../../../testing';
import type { SessionEntity } from '../session.entity';
import { groupByProject, matchesQuery, sessionSearchOf } from '../session-groups';

/**
 * How a session list is grouped and searched, for the console's sidebar and
 * the phone's Sessions tab: a project keeps its place, a session whose
 * project is gone still shows, and the search narrows on the name, the
 * project and the repositories.
 */
const session = (id: string, projectId: string, repos: string[], name = id): SessionEntity =>
  sessionEntity({
    id,
    projectId,
    name,
    checkouts: repos.map((githubRepoId) => sessionCheckout({ githubRepoId })),
  });

describe('groupByProject', () => {
  it('keeps the projects’ order, includes empty ones, and files orphans last', () => {
    const groups = groupByProject(
      [projectEntity('b', ['1']), projectEntity('a', ['2'])],
      [session('s1', 'a', ['2']), session('s2', 'gone', ['3']), session('s3', 'b', ['1'])],
    );
    expect(groups.map((group) => group.project?.id ?? null)).toEqual(['b', 'a', null]);
    expect(groups.map((group) => group.sessions.map((s) => s.id))).toEqual([
      ['s3'],
      ['s1'],
      ['s2'],
    ]);
    expect(groupByProject([projectEntity('empty', [])], [])[0]?.sessions).toEqual([]);
  });
});

describe('matchesQuery', () => {
  const search = (query: string, label = 'Unassigned') => sessionSearchOf(query, label);

  it('narrows on the name, ignoring case and blank queries', () => {
    const row = session('s', 'p', [], 'Wallet empty state');
    expect(matchesQuery(row, search('  '))).toBe(true);
    expect(matchesQuery(row, search('EMPTY'))).toBe(true);
    expect(matchesQuery(row, search('ledger'))).toBe(false);
  });

  it('matches the project the row is listed under and every repository it checked out', () => {
    const row = sessionEntity({
      name: 'Fix login',
      checkouts: [
        sessionCheckout({ repositoryFullName: 'acme/web' }),
        sessionCheckout({ repositoryFullName: 'acme/billing-api' }),
      ],
    });
    const peersyst = { name: 'Peersyst', isUnassigned: false };
    expect(matchesQuery(row, search('peersyst'), peersyst)).toBe(true);
    expect(matchesQuery(row, search('BILLING'))).toBe(true);
    expect(matchesQuery(row, search('acme/web'))).toBe(true);
    expect(matchesQuery(row, search('peersyst'))).toBe(false);
    expect(matchesQuery(row, search('mobile'), peersyst)).toBe(false);
  });

  /**
   * The API matches the stored project name; the Unassigned project is drawn
   * in the reader's language, so both searches match it by the label the
   * reader sees: "Sin asignar" found the live Unassigned sessions and none of
   * the deleted ones when only the sidebar knew the label.
   */
  it('matches the Unassigned project by the label the reader sees, and says so for the API', () => {
    const row = sessionEntity({ name: 'Fix login' });
    const unassigned = { name: 'Unassigned', isUnassigned: true };
    const spanish = search('sin asignar', 'Sin asignar');
    expect(spanish.unassigned).toBe(true);
    expect(matchesQuery(row, spanish, unassigned)).toBe(true);
    expect(matchesQuery(row, spanish, { name: 'Peersyst', isUnassigned: false })).toBe(false);
    expect(search('peersyst', 'Sin asignar').unassigned).toBe(false);
    expect(search('   ', 'Sin asignar').unassigned).toBe(false);
  });
});
