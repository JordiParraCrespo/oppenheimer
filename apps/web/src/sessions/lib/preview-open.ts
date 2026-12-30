import { accountStorage } from '@oppenheimer/frontend-core';

/**
 * Whether the side pane is open beside a session, kept on this device:
 * a reader who works with the device beside the terminal opens it once, not
 * on every session. The reader's choice, so the API never hears of it.
 */
const PREVIEW_OPEN_KEY = 'oppenheimer.session.preview';

/** Anything unreadable, or storage switched off, is closed. */
export function storedPreviewOpen(): boolean {
  try {
    return accountStorage.getItem(PREVIEW_OPEN_KEY) === 'open';
  } catch {
    return false;
  }
}

export function rememberPreviewOpen(open: boolean) {
  try {
    accountStorage.setItem(PREVIEW_OPEN_KEY, open ? 'open' : 'closed');
  } catch {
    // Private browsing or a full quota: the choice holds until the page reloads.
  }
}

/**
 * The previews the side pane can open, and the host's own desktop beside
 * them.
 */
export type PreviewTab = 'browser' | 'simulator' | 'desktop';
