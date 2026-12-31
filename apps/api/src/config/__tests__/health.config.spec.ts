import { afterEach, describe, expect, it, vi } from 'vitest';
import { healthConfig } from '../health.config';

const tokenOf = (length: number) => {
  vi.stubEnv('METRICS_TOKEN', 'k'.repeat(length));
  return healthConfig().metricsToken;
};

/** The token is all that stands between the internet and the metrics. */
describe('METRICS_TOKEN', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('stops the boot when it is short enough to guess, naming the variable', () => {
    expect(() => tokenOf(31)).toThrow(/METRICS_TOKEN.*at least 32 characters/s);
  });

  it('boots with 32 characters, and with none, which exports nothing', () => {
    expect(tokenOf(32)).toBe('k'.repeat(32));
    expect(tokenOf(0)).toBeUndefined();
  });
});
