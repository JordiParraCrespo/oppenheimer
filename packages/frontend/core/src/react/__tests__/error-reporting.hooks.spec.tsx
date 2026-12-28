import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { testKernel } from '../../__tests__/test-kernel';
import { OppenheimerProvider } from '../context';
import { useReportError } from '../error-reporting.hooks';

function setup() {
  const app = testKernel();
  const capture = vi.spyOn(app.errors, 'capture').mockReturnValue(true);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <OppenheimerProvider app={app}>{children}</OppenheimerProvider>
  );
  return { capture, wrapper };
}

describe('useReportError', () => {
  // A boundary re-renders while it is up: an error reported on every render
  // floods the reporter, and one told apart by its message hides the second.
  it('reports an error once however often its boundary renders, and the next one like it', () => {
    const { capture, wrapper } = setup();
    const first = new Error('broke');
    const second = new Error('broke');
    const { rerender } = renderHook(({ error }) => useReportError(error, 'route'), {
      wrapper,
      initialProps: { error: first },
    });
    rerender({ error: first });
    expect(capture.mock.calls).toEqual([[first, { tags: { boundary: 'route' } }]]);

    rerender({ error: second });
    expect(capture).toHaveBeenCalledTimes(2);
    expect(capture.mock.calls[1]?.[0]).toBe(second);
  });

  it('reports a thrown null once', () => {
    const { capture, wrapper } = setup();
    const { rerender } = renderHook(() => useReportError(null, 'route'), { wrapper });
    rerender();
    expect(capture.mock.calls).toEqual([[null, { tags: { boundary: 'route' } }]]);
  });

  it('draws on without a provider', () => {
    expect(() => renderHook(() => useReportError(new Error('broke'), 'route'))).not.toThrow();
  });
});
