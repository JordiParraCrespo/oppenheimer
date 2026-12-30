import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { DEFAULT_VOICE_SETTINGS } from '@oppenheimer/shared/schemas/voice';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import { voiceKeys } from '../voice.keys';
import { useUpdateVoiceSettings } from '../voice.queries';
import { fakeKernel } from './fake-kernel';

/**
 * The API keeps the choices it is not sent. A regression sent every one from
 * the cached copy, so picking who hears dictation put back a polish choice
 * another tab had changed.
 */
it('sends the voice choice made, and none of the others the cached copy holds', async () => {
  const available = { transcription: [], synthesis: [], polish: [] };
  const voice = { updateSettings: vi.fn().mockResolvedValue(undefined) };
  const app = fakeKernel({ [TOKENS.VoiceRepository]: voice });
  const queryClient = new QueryClient();
  queryClient.setQueryData(voiceKeys.settings(), { ...DEFAULT_VOICE_SETTINGS, available });
  const { result } = renderHook(() => useUpdateVoiceSettings(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <OppenheimerProvider app={app}>{children}</OppenheimerProvider>
      </QueryClientProvider>
    ),
  });

  const change = { transcriptionProvider: 'groq' as const, transcriptionModel: null };
  await act(() => result.current.mutateAsync(change));

  expect(voice.updateSettings).toHaveBeenCalledWith(change);
  expect(queryClient.getQueryData(voiceKeys.settings())).toEqual({
    ...DEFAULT_VOICE_SETTINGS,
    ...change,
    available,
  });
});
