import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnalyticsProjectPicker } from '../screens/analytics-tabs/analytics-project-picker';

/**
 * Analytics opened on a project past the picker's first page names it from
 * its own read. What breaks this: that read failing leaves the trigger on
 * "not loaded" while the list says nothing failed and offers no way to read
 * it again.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

const choice = vi.hoisted(() => ({
  pickerFailed: false,
  pickedFailed: true,
  retry: vi.fn(),
  retryPicked: vi.fn(),
}));

vi.mock('../screens/analytics-tabs/hooks/use-analytics-project-choice', () => ({
  useAnalyticsProjectChoice: () => ({
    picker: {
      search: vi.fn(),
      items: [{ id: 'p-1', name: 'Website', isUnassigned: false }],
      more: 0,
      loading: false,
      failed: choice.pickerFailed ? new Error('down') : null,
      retry: choice.retry,
    },
    picked: undefined,
    pickedFailed: choice.pickedFailed,
    retryPicked: choice.retryPicked,
    projectId: '7c1f0a52-1d3e-4b55-9a8e-6d2f3c4b5a6e',
    setProject: vi.fn(),
  }),
}));

afterEach(() => {
  cleanup();
  choice.pickerFailed = false;
  choice.pickedFailed = true;
  vi.clearAllMocks();
});

describe('the Analytics project picker', () => {
  it('says the picked project could not be read, and reads it again on Try again', () => {
    render(<AnalyticsProjectPicker />);
    fireEvent.click(screen.getByText('common.projectPicker.unread'));

    expect(screen.getByText('analytics.project.loadFailed')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(choice.retryPicked).toHaveBeenCalledOnce();
    expect(choice.retry).not.toHaveBeenCalled();
  });

  it('reads again only the list when it alone failed', () => {
    choice.pickerFailed = true;
    choice.pickedFailed = false;
    render(<AnalyticsProjectPicker />);
    fireEvent.click(screen.getByText('analytics.project.picked'));

    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(choice.retry).toHaveBeenCalledOnce();
    expect(choice.retryPicked).not.toHaveBeenCalled();
  });
});
