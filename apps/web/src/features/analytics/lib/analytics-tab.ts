import { accountStorage } from '@oppenheimer/frontend-core';
import { ANALYTICS_TABS, type AnalyticsTab } from './analytics-search';

const TAB_KEY = 'oppenheimer.analytics.tab';

function isTab(value: unknown): value is AnalyticsTab {
  return typeof value === 'string' && (ANALYTICS_TABS as readonly string[]).includes(value);
}

/**
 * The tab `/analytics` opens on this device: the last one the reader used,
 * AI the first time or when storage cannot be read or holds a tab that no
 * longer exists.
 */
export function lastAnalyticsTab(): AnalyticsTab {
  try {
    const stored = accountStorage.getItem(TAB_KEY);
    return isTab(stored) ? stored : 'ai';
  } catch {
    return 'ai';
  }
}

/** Remembers the tab the reader is on; a storage that refuses is ignored. */
export function rememberAnalyticsTab(tab: AnalyticsTab): void {
  try {
    accountStorage.setItem(TAB_KEY, tab);
  } catch {
    // Private windows and full storage refuse writes; the next visit opens on AI.
  }
}
