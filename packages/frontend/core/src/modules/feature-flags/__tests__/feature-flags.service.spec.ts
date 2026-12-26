import type { ClientFeatureFlagKey } from '@oppenheimer/shared/feature-flags';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { ANALYTICS_EVENTS } from '../../analytics/analytics.events';
import { AnalyticsService } from '../../analytics/analytics.service';
import { NoopAnalyticsClient } from '../../analytics/noop-analytics.client';
import { type AuthStore, createAuthStore } from '../../auth/auth.state';
import type { FeatureFlagsRepository } from '../feature-flags.repository';
import { FeatureFlagsService } from '../feature-flags.service';

// Exposure is only recorded for experiments and the shipped catalog holds
// none, so the test makes one of its flags an experiment.
vi.mock('@oppenheimer/shared/feature-flags/catalog', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@oppenheimer/shared/feature-flags/catalog')>();
  return {
    ...actual,
    getFlagDefinition: (key: ClientFeatureFlagKey) =>
      key === 'visual_html'
        ? {
            description: 'x',
            kind: 'experiment',
            owner: 'x',
            expiresAt: '2099-01-01',
            client: true,
            type: 'variant',
            variants: ['control', 'bold'],
            defaultValue: 'control',
          }
        : actual.getFlagDefinition(key),
  };
});

describe('FeatureFlagsService', () => {
  let repository: { get: Mock<FeatureFlagsRepository['get']> };
  let analytics: AnalyticsService;
  let service: FeatureFlagsService;
  let auth: AuthStore;

  beforeEach(() => {
    repository = {
      get: vi.fn<FeatureFlagsRepository['get']>().mockResolvedValue({ version: 'v1', flags: {} }),
    };
    analytics = new AnalyticsService(new NoopAnalyticsClient());
    vi.spyOn(analytics, 'capture');
    auth = createAuthStore();
    service = new FeatureFlagsService(
      repository,
      { platform: 'ios', appVersion: '2.1.0' },
      analytics,
      auth,
    );
  });

  it('asks for the flags with the platform and build the app reported', async () => {
    await service.get();
    expect(repository.get).toHaveBeenCalledWith({ platform: 'ios', appVersion: '2.1.0' });
  });

  it('lets a failure reject rather than resolving to defaults', async () => {
    repository.get.mockRejectedValue(new Error('offline'));
    await expect(service.get()).rejects.toThrow('offline');
  });

  it('records an experiment exposure once per variant', () => {
    service.recordExposure('visual_html', 'bold');
    service.recordExposure('visual_html', 'bold');
    service.recordExposure('visual_html', 'control');

    expect(analytics.capture).toHaveBeenCalledTimes(2);
    expect(analytics.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.FEATURE_FLAG_EXPOSED, {
      flag: 'visual_html',
      variant: 'bold',
    });
  });

  it('records the same variant again for the next person to sign in', () => {
    auth.setState({ isAuthenticated: true });
    service.recordExposure('visual_html', 'bold');
    auth.setState({ isAuthenticated: false });
    auth.setState({ isAuthenticated: true });
    service.recordExposure('visual_html', 'bold');
    expect(analytics.capture).toHaveBeenCalledTimes(2);
  });

  it('records nothing for a flag that is not an experiment', () => {
    service.recordExposure('api_token_creation', true);
    expect(analytics.capture).not.toHaveBeenCalled();
  });
});
