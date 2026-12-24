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
 * The API replaces the voice settings whole. A regression built that whole
 * from the cached copy, so picking who hears dictation put back a polish
 * choice another tab had changed.
 */
it('lays a voice choice over what is stored now, not over the cached copy', async () => {
  const available = { transcription: [], synthesis: [], polish: [] };
  const stored = { ...DEFAULT_VOICE_SETTINGS, polishProvider: 'off' as const };
  const voice = {
    settings: vi.fn().mockResolvedValue({ ...stored, available }),
    updateSettings: vi.fn().mockResolvedValue(undefined),
  };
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

  await act(() =>
    result.current.mutateAsync({ transcriptionProvider: 'groq', transcriptionModel: null }),
  );

  const saved = { ...stored, transcriptionProvider: 'groq', transcriptionModel: null };
  expect(voice.updateSettings).toHaveBeenCalledWith(saved);
  expect(queryClient.getQueryData(voiceKeys.settings())).toEqual({ ...saved, available });
});
