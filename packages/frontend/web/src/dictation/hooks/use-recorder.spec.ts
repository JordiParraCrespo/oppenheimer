import { act, renderHook } from '@testing-library/react';
import { Activity, createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useRecorder } from './use-recorder';

/**
 * The microphone's life. The regressions this guards: the browser's recording
 * light left on after the screen went, and a recording handed to a handler
 * from an older render.
 */

const track = { stop: vi.fn() };
const stream = { getTracks: () => [track] };
const getUserMedia = vi.fn();
let hear: () => void = () => {};

beforeEach(() => {
  vi.clearAllMocks();
  getUserMedia.mockResolvedValue(stream);
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  vi.stubGlobal(
    'AudioContext',
    class {
      currentTime = 0;
      sampleRate = 16_000;
      destination = {};
      close = async () => {};
      createMediaStreamSource = () => ({ connect: () => {} });
      createScriptProcessor = () => {
        const processor = {
          onaudioprocess: null as null | ((event: unknown) => void),
          connect: () => {},
          disconnect: () => {},
        };
        hear = () =>
          processor.onaudioprocess?.({
            inputBuffer: { getChannelData: () => new Float32Array(4096).fill(0.5) },
          });
        return processor;
      };
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

const record = (onRecorded = vi.fn()) =>
  renderHook((props) => useRecorder({ ...props, sampleRate: 16_000, maxSeconds: 60 }), {
    initialProps: { onRecorded },
  });

it('closes the microphone when the screen goes', async () => {
  const { result, unmount } = record();
  await act(async () => result.current.start());
  expect(result.current.state).toBe('recording');
  expect(track.stop).not.toHaveBeenCalled();
  unmount();
  expect(track.stop).toHaveBeenCalledOnce();
});

// What breaks this: a recorder that comes back "recording" with no microphone.
it('is idle when a hidden screen shows again', async () => {
  let mode: 'visible' | 'hidden' = 'visible';
  const { result, rerender } = renderHook(
    () => useRecorder({ onRecorded: vi.fn(), sampleRate: 16_000, maxSeconds: 60 }),
    {
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(Activity, { mode, children }),
    },
  );
  await act(async () => result.current.start());
  expect(result.current.state).toBe('recording');
  mode = 'hidden';
  rerender();
  mode = 'visible';
  rerender();
  expect(track.stop).toHaveBeenCalledOnce();
  expect(result.current.state).toBe('idle');
});

it('closes a microphone that opens after the screen went', async () => {
  let open: (value: unknown) => void = () => {};
  getUserMedia.mockReturnValue(new Promise((done) => (open = done)));
  const { result, unmount } = record();
  act(() => result.current.start());
  unmount();
  await act(async () => open(stream));
  expect(track.stop).toHaveBeenCalledOnce();
});

it('hands the recording to the latest handler', async () => {
  const [older, latest] = [vi.fn(), vi.fn()];
  const { result, rerender } = record(older);
  await act(async () => result.current.start());
  const { stop } = result.current;
  rerender({ onRecorded: latest });
  act(() => {
    hear();
    stop();
  });
  expect(older).not.toHaveBeenCalled();
  expect(latest).toHaveBeenCalledOnce();
});
