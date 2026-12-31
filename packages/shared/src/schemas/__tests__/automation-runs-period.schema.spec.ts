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

// The reference promises both; nothing else notices a window or a chart of another length.
it('reads thirty days of runs when no window and no days are named', () => {
  expect(listAutomationRunsQuerySchema.parse({}).window).toBe('30d');
  expect(runHistoryQuerySchema.parse({}).days).toBe(30);
});

it('takes a history of ninety days and refuses ninety-one, or none', () => {
  expect(runHistoryQuerySchema.safeParse({ days: '90' }).success).toBe(true);
  expect(runHistoryQuerySchema.safeParse({ days: '91' }).success).toBe(false);
  expect(runHistoryQuerySchema.safeParse({ days: '0' }).success).toBe(false);
});
