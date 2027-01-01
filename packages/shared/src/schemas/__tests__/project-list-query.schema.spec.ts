import { describe, expect, it } from 'vitest';
import { listProjectsQuerySchema, PROJECT_IDS_MAX, PROJECT_SLUGS_MAX } from '../project.schema.js';
import { heldAt, letters, limitsHeldBy } from './refused-at.spec-support.js';

/**
 * A view whose address picks projects by slug (`?project=web,billing`) reads
 * them with `GET /projects?slugs=…`. A regression that read the list as one
 * slug, or let an unbounded list through to the `IN (…)`, breaks both.
 */
describe('listProjectsQuerySchema: slugs', () => {
  it('reads a comma-separated list, each slug trimmed, empty entries skipped', () => {
    expect(listProjectsQuerySchema.parse({ slugs: 'web, billing,,unassigned' }).slugs).toEqual([
      'web',
      'billing',
      'unassigned',
    ]);
  });

  it('refuses more slugs than one read takes, and an empty list', () => {
    const many = Array.from({ length: PROJECT_SLUGS_MAX + 1 }, (_, i) => `p-${i}`).join(',');
    expect(listProjectsQuerySchema.safeParse({ slugs: many }).success).toBe(false);
    expect(listProjectsQuerySchema.safeParse({ slugs: ',' }).success).toBe(false);
  });
});

/**
 * A read that names projects by id past the walk of the list (the
 * milestones timeline) asks `GET /projects?ids=…`: a regression that let a
 * non-id through would reach the `IN (…)` on a uuid column as a 500.
 */
describe('listProjectsQuerySchema: ids', () => {
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

  it('reads a comma-separated list of ids', () => {
    expect(listProjectsQuerySchema.parse({ ids: `${id(1)},${id(2)}` }).ids).toEqual([id(1), id(2)]);
  });

  it('refuses a non-id, more ids than a page, and an empty list', () => {
    expect(listProjectsQuerySchema.safeParse({ ids: 'web' }).success).toBe(false);
    const many = Array.from({ length: PROJECT_IDS_MAX + 1 }, (_, n) => id(n)).join(',');
    expect(listProjectsQuerySchema.safeParse({ ids: many }).success).toBe(false);
    expect(listProjectsQuerySchema.safeParse({ ids: ',' }).success).toBe(false);
  });
});

it('holds a slug it is given to the longest one there is', () => {
  expect(
    limitsHeldBy(listProjectsQuerySchema, (over) => ({ slugs: `web,${letters(60 + over)}` })),
  ).toEqual(heldAt('slugs.1'));
});
