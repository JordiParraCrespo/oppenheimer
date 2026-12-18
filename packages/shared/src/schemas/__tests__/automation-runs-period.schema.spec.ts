import { describe, expect, it } from 'vitest';
import { listAutomationRunsQuerySchema, runHistoryQuerySchema } from '../automation.schema';

// The runs list and the history chart take the same picked days; a rule that
// drifted on one of them would let the chart and the list disagree.
describe.each([
  ['the runs list', listAutomationRunsQuerySchema],
  ['the run history', runHistoryQuerySchema],
] as const)('picked days on %s', (_, schema) => {
  it('takes both ends, in order, up to ninety days', () => {
    expect(schema.safeParse({ from: '2026-01-01', to: '2026-03-31' }).success).toBe(true);
    expect(schema.safeParse({ from: '2026-12-17', to: '2026-12-17' }).success).toBe(true);
  });

  it('refuses one end alone, the ends reversed, and a ninety-first day', () => {
    expect(schema.safeParse({ from: '2026-12-01' }).success).toBe(false);
    expect(schema.safeParse({ to: '2026-12-01' }).success).toBe(false);
    expect(schema.safeParse({ from: '2026-12-07', to: '2026-12-01' }).success).toBe(false);
    expect(schema.safeParse({ from: '2026-01-01', to: '2026-04-01' }).success).toBe(false);
  });
});
