import { describe, expect, it } from 'vitest';
import { listProjectsQuerySchema, PROJECT_SLUGS_MAX } from '../project.schema.js';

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
