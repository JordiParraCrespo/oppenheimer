import type { z } from 'zod';

/** Where a schema refuses a value, as dotted paths, so a spec can tell the rule it means from any other. */
export function refusedAt(schema: z.ZodType, value: unknown): string[] {
  const issues = schema.safeParse(value).error?.issues ?? [];
  return issues.map((issue) => issue.path.join('.'));
}
