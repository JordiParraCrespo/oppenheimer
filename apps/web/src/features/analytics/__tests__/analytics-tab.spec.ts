import { accountStorage, activeAccountStore } from '@oppenheimer/frontend-core';
import { afterEach, describe, expect, it } from 'vitest';
import { lastAnalyticsTab, rememberAnalyticsTab } from '../lib/analytics-tab';

// Device-local state is the tab's account's, kept under `<user id>:<key>`.
activeAccountStore.setState({ accountId: 'account-1' });

afterEach(() => window.localStorage.clear());

describe('the Analytics tab /analytics opens', () => {
  it('is AI the first time', () => {
    expect(lastAnalyticsTab()).toBe('ai');
  });

  it('is the tab the reader used last', () => {
    rememberAnalyticsTab('github');
    expect(lastAnalyticsTab()).toBe('github');
  });

  it('falls back to AI when the stored tab no longer exists, rather than redirecting to a dead route', () => {
    accountStorage.setItem('oppenheimer.analytics.tab', 'reports');
    expect(lastAnalyticsTab()).toBe('ai');
  });
});
