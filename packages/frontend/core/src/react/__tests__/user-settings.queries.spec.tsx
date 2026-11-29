import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { OppenheimerApp } from '../../di/oppenheimer-app';
import { OppenheimerProvider } from '../context';
import { useSetClaudeRemoteControl, useUserSettings } from '../user-settings.queries';

const SAVED = { userId: 'user-1', theme: 'dark', locale: 'en' };

function setup() {
  const userSettings = {
    get: vi.fn().mockResolvedValue(SAVED),
    setClaudeRemoteControl: vi.fn(),
  };
  const app = { userSettings } as unknown as OppenheimerApp;
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <OppenheimerProvider app={app}>{children}</OppenheimerProvider>
    </QueryClientProvider>
  );
  return { wrapper, userSettings, queryClient };
}

describe('user settings', () => {
  it('serves the preferences the kernel service read', async () => {
    const { wrapper } = setup();

    const { result } = renderHook(() => useUserSettings(), { wrapper });

    await waitFor(() => expect(result.current.data).toEqual(SAVED));
  });

  // A settings read in flight when the switch is saved (a refocus, a
  // remount) must not land after the save and put the old value back.
  it('keeps what a save answered when an older read was still in flight', async () => {
    const { wrapper, userSettings } = setup();
    const { result } = renderHook(
      () => ({ settings: useUserSettings(), set: useSetClaudeRemoteControl() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.settings.data).toEqual(SAVED));

    let finishOldRead: (value: unknown) => void = () => {};
    userSettings.get.mockReturnValueOnce(
      new Promise((resolve) => {
        finishOldRead = resolve;
      }),
    );
    void result.current.settings.refetch();
    userSettings.setClaudeRemoteControl.mockResolvedValue({ ...SAVED, claudeRemoteControl: true });

    await act(() => result.current.set.mutateAsync(true));
    finishOldRead({ ...SAVED, claudeRemoteControl: false });

    await waitFor(() =>
      expect(result.current.settings.data).toMatchObject({ claudeRemoteControl: true }),
    );
  });
});
