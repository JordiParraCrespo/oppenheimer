import type { z } from 'zod';

/** Where a schema refuses a value, as dotted paths, so a spec can tell the rule it means from any other. */
export function refusedAt(schema: z.ZodType, value: unknown): string[] {
  const issues = schema.safeParse(value).error?.issues ?? [];
  return issues.map((issue) => issue.path.join('.'));
}

/**
 * Where a schema refuses a body whose limited fields are all at their limit (nowhere,
 * or the body is wrong), and then all one past it. `holding` builds the body with
 * `over` added to each limit.
 */
export function limitsHeldBy(schema: z.ZodType, holding: (over: number) => unknown) {
  return { atTheLimit: refusedAt(schema, holding(0)), onePast: refusedAt(schema, holding(1)) };
}

/** What `limitsHeldBy` answers when each of `fields` stops at its limit. */
export const heldAt = (...fields: string[]) => ({ atTheLimit: [], onePast: fields });

export const letters = (length: number) => 'a'.repeat(length);

/** A list of that many, each made from its place in it. */
export const listOf = <Item>(length: number, item: (at: number) => Item): Item[] =>
  Array.from({ length }, (_, at) => item(at));

/** A different uuid for each place. */
export const uuidAt = (at: number) => `3f0d9e2c-6a4b-4e9a-9c3d-${String(at).padStart(12, '0')}`;
