import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import { toolErrors } from '../screens/analytics/lib/tool-errors';

// What breaks this: a tool whose agent reports no outcome read as one that never failed.
describe('toolErrors', () => {
  const t = ((key: string, values?: { rate?: number }) =>
    `${key.replace('analytics.tools.', '')} ${values?.rate ?? ''}`.trim()) as unknown as TFunction;

  it('tells never reported from never failed', () => {
    expect(toolErrors({ errors: null, calls: 4 }, t)).toBe('errorsUnknown');
    expect(toolErrors({ errors: 0, calls: 4 }, t)).toBeUndefined();
    expect(toolErrors({ errors: 1, calls: 4 }, t)).toBe('errors 25');
  });
});
