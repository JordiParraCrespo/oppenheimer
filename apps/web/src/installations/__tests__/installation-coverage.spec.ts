import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import { installationCoverage } from '../screens/onboarding-github/lib/installation-coverage';

const t = ((key: string, words?: object) =>
  words ? `${key} ${Object.values(words).join(' ')}` : key) as unknown as TFunction;

/** A count still in flight is not drawn as no repositories. */
describe('installationCoverage', () => {
  it('says every repository, how many, or neither while the count is read', () => {
    const chosen = { coversEveryRepository: false };
    expect(installationCoverage({ coversEveryRepository: true }, undefined, t)).toBe(
      'onboarding.flow.github.connectedAll',
    );
    expect(installationCoverage(chosen, undefined, t)).toBe(
      'onboarding.flow.github.connectedPending',
    );
    expect(installationCoverage(chosen, 0, t)).toBe('onboarding.flow.github.connected 0');
  });
});
