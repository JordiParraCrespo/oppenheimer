import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import { useSessionStream } from '../sessions.stream';
import { fakeKernel } from './fake-kernel';

const flag = vi.hoisted(() => ({ on: false }));
vi.mock('@oppenheimer/frontend-core/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@oppenheimer/frontend-core/react')>()),
  useFeatureFlag: () => flag.on,
}));

// A factory that changed when the flags arrived rebuilt the terminal under the
// person typing; one that kept the first answer never took the direct path.
it('keeps one factory as the flag arrives, and a stream already open asks its latest value', () => {
  const openStream = vi.fn(
    (_id: string, _window: number, _options: { direct: () => boolean }) => ({}),
  );
  const app = fakeKernel({ [TOKENS.SessionsService]: { openStream } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <OppenheimerProvider app={app}>{children}</OppenheimerProvider>
  );
  const { result, rerender } = renderHook(() => useSessionStream('s-1', 2), { wrapper });
  const factory = result.current;
  factory();
  expect(openStream).toHaveBeenCalledWith('s-1', 2, expect.anything());
  const direct = openStream.mock.calls[0]?.[2].direct;
  expect(direct?.()).toBe(false);

  flag.on = true;
  rerender();
  expect(result.current).toBe(factory);
  expect(direct?.()).toBe(true);
});
