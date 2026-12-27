import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { testKernel } from '../../__tests__/test-kernel';
import { UserSettingsEntity } from '../../modules/user-settings/user-settings.entity';
import { OppenheimerProvider } from '../context';
import { useSetClaudeRemoteControl, useUserSettings } from '../user-settings.queries';

const AT = new Date('2026-01-01T09:00:00Z');
const settings = (claudeRemoteControl: boolean) =>
  new UserSettingsEntity(
    'user-1',
    'dark',
    'en',
    'comfortable',
    false,
    false,
    claudeRemoteControl,
    300,
    AT,
    AT,
  );
const SAVED = settings(false);

function setup() {
  const app = testKernel();
  const userSettings = {
    get: vi.spyOn(app.userSettings, 'get').mockResolvedValue(SAVED),
    setClaudeRemoteControl: vi.spyOn(app.userSettings, 'setClaudeRemoteControl'),
  };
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

    let finishOldRead: (value: UserSettingsEntity) => void = () => {};
    userSettings.get.mockReturnValueOnce(
      new Promise((resolve) => {
        finishOldRead = resolve;
      }),
    );
    void result.current.settings.refetch();
    userSettings.setClaudeRemoteControl.mockResolvedValue(settings(true));

    await act(() => result.current.set.mutateAsync(true));
    finishOldRead(settings(false));

    await waitFor(() =>
      expect(result.current.settings.data).toMatchObject({ claudeRemoteControl: true }),
    );
  });
});
