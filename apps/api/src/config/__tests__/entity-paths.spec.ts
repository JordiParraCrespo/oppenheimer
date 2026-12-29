import { globSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { entityGlobs } from '../entity-paths';

const SOURCE_ROOT = resolve(__dirname, '../..');

/**
 * The TypeORM CLI and the seed find entities (`@Entity`, `@ViewEntity`,
 * `@ChildEntity`, an `EntitySchema`) by `entityGlobs`, one module's
 * `database/*.orm-entity.ts` at a time. An entity declared anywhere else is
 * still registered by the app through `forFeature`, but the CLI never sees it:
 * `migration:generate` would diff the schema without it and the seed could
 * not write it.
 */
describe('entity paths', () => {
  it('declare every ORM entity where the CLI finds it', () => {
    const declaring = readdirSync(SOURCE_ROOT, { recursive: true })
      .map(String)
      .filter(
        (file) => file.endsWith('.ts') && !file.endsWith('.spec.ts') && !file.includes('__tests__'),
      )
      .filter((file) =>
        /@(Entity|ViewEntity|ChildEntity)\(|new EntitySchema\b/.test(
          readFileSync(resolve(SOURCE_ROOT, file), 'utf8'),
        ),
      );
    const found = new Set(globSync(entityGlobs(SOURCE_ROOT)));
    const misplaced = declaring.filter((file) => !found.has(resolve(SOURCE_ROOT, file)));
    expect(declaring.length).toBeGreaterThan(0);
    expect(misplaced).toEqual([]);
  });
});
