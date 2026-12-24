// @vitest-environment node
import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import { codeValue, hostValue } from '../screens/onboarding-ready/lib/ready-values';

const t = ((key: string, options?: object) =>
  options ? `${key} ${JSON.stringify(options)}` : key) as unknown as TFunction;

const answered = <T>(value: T | undefined) => ({ value, isPending: false, isError: false });
const pending = { value: undefined, isPending: true, isError: false };
const failed = { value: undefined, isPending: false, isError: true };

/**
 * The last step's summary. What breaks this: a failed read said as "no
 * GitHub" or "no host", a skipped step that waits for good, or "0
 * repositories" under a connection that just succeeded.
 */
describe('the Ready summary', () => {
  it('waits for, or says it could not read, only a step that ran', () => {
    expect(hostValue(true, pending, t)).toBeNull();
    expect(hostValue(true, failed, t)).toBe('onboarding.flow.ready.failed');
    expect(hostValue(false, pending, t)).toBe('onboarding.flow.ready.noHost');
    expect(codeValue(true, pending, pending, t)).toBeNull();
    expect(codeValue(true, failed, pending, t)).toBe('onboarding.flow.ready.failed');
    expect(codeValue(false, failed, pending, t)).toBe('onboarding.flow.ready.noGithub');
  });

  it('counts the repositories only once the count is known', () => {
    const some = answered({ accountLogin: 'acme', coversEveryRepository: false });
    expect(codeValue(true, some, pending, t)).toBe('acme');
    expect(codeValue(true, some, failed, t)).toBe('onboarding.flow.ready.failed');
    expect(codeValue(true, some, answered({ total: 3 }), t)).toContain('"count":3');
    const every = answered({ accountLogin: 'acme', coversEveryRepository: true });
    expect(codeValue(true, every, failed, t)).toBe('acme');
  });
});
