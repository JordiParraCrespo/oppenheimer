import * as root from '@oppenheimer/frontend-core';
import * as kernel from '@oppenheimer/frontend-core/kernel';
import * as bindings from '@oppenheimer/frontend-core/react';
import { expect, it } from 'vitest';

// A second copy of a store, a token or an error class type-checks, and then
// fails `instanceof`, a container lookup or a subscription at run time.
it('shares every instance with the root, which is the kernel entry plus the React bindings', () => {
  const parts: Record<string, unknown> = { ...kernel, ...bindings };
  const whole: Record<string, unknown> = { ...root };

  expect(Object.keys(whole).sort()).toEqual(Object.keys(parts).sort());
  for (const [name, value] of Object.entries(parts)) {
    expect(whole[name], name).toBe(value);
  }
});
