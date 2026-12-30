import { describe, expect, it } from 'vitest';
import { z } from 'zod';

const FILES = import.meta.glob<Record<string, unknown>>('../**/*.schema.ts', { eager: true });

const contracts = Object.entries(FILES).flatMap(([path, exported]) =>
  Object.entries(exported)
    .filter((entry): entry is [string, z.ZodType] => entry[1] instanceof z.ZodType)
    .map(([name, schema]) => ({ path, name, schema, id: schema.meta()?.id as string | undefined })),
);

describe('the contracts', () => {
  // The document keeps one schema for each name, so the second would replace the
  // first in it, and clients would be generated from the wrong one.
  it('give each schema a name no other has', () => {
    const named = contracts.filter(({ id }) => id !== undefined);
    const byId = Map.groupBy(named, ({ id }) => id);
    const repeated = [...byId]
      .filter(([, group]) => new Set(group.map(({ schema }) => schema)).size > 1)
      .map(([id, group]) => [id, group.map(({ path, name }) => `${path} ${name}`)]);
    expect(named.length).toBeGreaterThan(0);
    expect(repeated).toEqual([]);
  });

  // A `z.date()` or a transform has no JSON form: the document would lose the field.
  it.each(contracts)('can be written as JSON: $path $name', ({ schema }) => {
    expect(() => z.toJSONSchema(schema)).not.toThrow();
  });
});
