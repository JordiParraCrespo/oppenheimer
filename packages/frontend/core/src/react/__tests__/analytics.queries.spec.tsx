import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { testKernel } from '../../__tests__/test-kernel';
import { ANALYTICS_EVENTS, type AnalyticsEvent } from '../../modules/analytics/analytics.events';
import { useCaptureEvent, useCaptureOnMount, usePageView } from '../analytics.queries';
import { OppenheimerProvider } from '../context';

function setup() {
  const app = testKernel();
  const capture = vi.spyOn(app.analytics, 'capture');
  const pageView = vi.spyOn(app.analytics, 'pageView');

  // Retries would turn a deliberate failure into a multi-second test, and
  // caching across tests would leak one case's state into the next.
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });

  function wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <OppenheimerProvider app={app}>{children}</OppenheimerProvider>
      </QueryClientProvider>
    );
  }

  return { wrapper, capture, pageView };
}

describe('useCaptureEvent', () => {
  it('captures through the service', async () => {
    const { wrapper, capture } = setup();
    const { result } = renderHook(() => useCaptureEvent(), { wrapper });

    act(() => {
      result.current.mutate({
        event: ANALYTICS_EVENTS.USER_SIGNED_IN,
        properties: { method: 'password' },
      });
    });

    await waitFor(() =>
      expect(capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.USER_SIGNED_IN, {
        method: 'password',
      }),
    );
  });

  it('keeps a stable mutate identity across re-renders', () => {
    const { wrapper } = setup();
    const { result, rerender } = renderHook(() => useCaptureEvent(), {
      wrapper,
    });

    const first = result.current.mutate;
    rerender();

    expect(result.current.mutate).toBe(first);
  });
});

describe('useCaptureOnMount', () => {
  it('captures once on mount', async () => {
    const { wrapper, capture } = setup();
    renderHook(() => useCaptureOnMount(ANALYTICS_EVENTS.USER_SIGNED_UP), {
      wrapper,
    });

    await waitFor(() => expect(capture).toHaveBeenCalledTimes(1));
    expect(capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.USER_SIGNED_UP, undefined);
  });

  it('does not re-capture when properties get a new object identity', async () => {
    const { wrapper, capture } = setup();
    const { rerender } = renderHook(
      () => useCaptureOnMount(ANALYTICS_EVENTS.USER_SIGNED_UP, { source: 'login' }),
      { wrapper },
    );

    rerender();
    rerender();

    await waitFor(() => expect(capture).toHaveBeenCalledTimes(1));
    expect(capture).toHaveBeenCalledTimes(1);
  });

  it('captures again when the event name changes, with the latest properties', async () => {
    const { wrapper, capture } = setup();
    const { rerender } = renderHook(
      ({ event, source }: { event: AnalyticsEvent; source: string }) =>
        useCaptureOnMount(event, { source }),
      {
        wrapper,
        initialProps: { event: ANALYTICS_EVENTS.USER_SIGNED_UP as AnalyticsEvent, source: 'login' },
      },
    );
    await waitFor(() => expect(capture).toHaveBeenCalledTimes(1));

    rerender({ event: ANALYTICS_EVENTS.USER_SIGNED_IN, source: 'banner' });

    await waitFor(() => expect(capture).toHaveBeenCalledTimes(2));
    expect(capture).toHaveBeenLastCalledWith(ANALYTICS_EVENTS.USER_SIGNED_IN, {
      source: 'banner',
    });
  });

  it('captures once per mounted component, not once per tree', async () => {
    const { wrapper: Wrapper, capture } = setup();

    function Banner() {
      useCaptureOnMount(ANALYTICS_EVENTS.USER_SIGNED_UP);
      return null;
    }

    render(
      <Wrapper>
        <Banner />
        <Banner />
      </Wrapper>,
    );

    await waitFor(() => expect(capture).toHaveBeenCalledTimes(2));
  });
});

describe('usePageView', () => {
  it('records a view on mount and on every path change', async () => {
    const { wrapper, pageView } = setup();
    const { rerender } = renderHook(({ path }) => usePageView(path), {
      wrapper,
      initialProps: { path: '/dashboard' },
    });

    await waitFor(() => expect(pageView).toHaveBeenCalledWith('/dashboard'));

    rerender({ path: '/settings' });

    await waitFor(() => expect(pageView).toHaveBeenCalledWith('/settings'));
    expect(pageView).toHaveBeenCalledTimes(2);

    // Going back to a page is a view of it too.
    rerender({ path: '/dashboard' });
    expect(pageView.mock.calls.map(([path]) => path)).toEqual([
      '/dashboard',
      '/settings',
      '/dashboard',
    ]);
  });

  it('does not re-record when the path is unchanged', async () => {
    const { wrapper, pageView } = setup();
    const { rerender } = renderHook(({ path }) => usePageView(path), {
      wrapper,
      initialProps: { path: '/dashboard' },
    });

    await waitFor(() => expect(pageView).toHaveBeenCalledTimes(1));

    rerender({ path: '/dashboard' });
    rerender({ path: '/dashboard' });

    expect(pageView).toHaveBeenCalledTimes(1);
  });
});
