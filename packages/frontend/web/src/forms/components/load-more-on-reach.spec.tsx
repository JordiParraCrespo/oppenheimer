import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoadMoreOnReach } from './load-more-on-reach';

/**
 * The foot that reads a list's next page once it is scrolled into view. What
 * it guards: a page read before the reader reaches the foot, a short page
 * that leaves the foot in view and stalls the list, and a failed page read
 * again and again on its own instead of waiting for Try again.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { exists: () => false, t: (key: string) => key },
  }),
}));

vi.mock('@oppenheimer/frontend-core/react', async (original) => ({
  ...(await original<typeof import('@oppenheimer/frontend-core/react')>()),
  useErrorMessage: () => (_error: unknown, fallback: string) => ({ message: fallback }),
}));

let observers: { callback: IntersectionObserverCallback; elements: Element[] }[] = [];

function scrollIntoView(visible: boolean) {
  for (const observer of observers) {
    observer.callback(
      observer.elements.map(
        (target) => ({ isIntersecting: visible, target }) as IntersectionObserverEntry,
      ),
      {} as IntersectionObserver,
    );
  }
}

beforeEach(() => {
  observers = [];
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      private readonly entry: { callback: IntersectionObserverCallback; elements: Element[] };
      constructor(callback: IntersectionObserverCallback) {
        this.entry = { callback, elements: [] };
        observers.push(this.entry);
      }
      observe(element: Element) {
        this.entry.elements.push(element);
      }
      disconnect() {
        observers = observers.filter((observer) => observer !== this.entry);
      }
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function list(patch: Partial<Parameters<typeof LoadMoreOnReach>[0]['list']> = {}) {
  return { hasMore: true, loadMore: vi.fn(), loadingMore: false, moreError: null, ...patch };
}

function foot(props: ReturnType<typeof list>) {
  return <LoadMoreOnReach list={props} pendingLabel="Loading…" failedFallback="Could not load" />;
}

describe('LoadMoreOnReach', () => {
  it('reads the next page only once the foot is in view', () => {
    const props = list();
    render(foot(props));
    expect(props.loadMore).not.toHaveBeenCalled();
    act(() => scrollIntoView(false));
    expect(props.loadMore).not.toHaveBeenCalled();
    act(() => scrollIntoView(true));
    expect(props.loadMore).toHaveBeenCalledTimes(1);
  });

  it('says the page is on its way, then reads the next when the foot is still in view', () => {
    const loadMore = vi.fn();
    const { rerender } = render(foot(list({ loadMore, loadingMore: true })));
    expect(screen.getByRole('status').textContent).toBe('Loading…');
    act(() => scrollIntoView(true));
    expect(loadMore).not.toHaveBeenCalled();

    rerender(foot(list({ loadMore })));
    act(() => scrollIntoView(true));
    expect(loadMore).toHaveBeenCalledTimes(1);
  });

  it('draws nothing once the list is read', () => {
    const { container } = render(foot(list({ hasMore: false })));
    expect(container.innerHTML).toBe('');
  });

  it('waits for Try again after a failed page rather than reading it again on its own', () => {
    const props = list({ moreError: new Error('down') });
    render(foot(props));
    act(() => scrollIntoView(true));
    expect(props.loadMore).not.toHaveBeenCalled();
    expect(screen.getByText('Could not load')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(props.loadMore).toHaveBeenCalledTimes(1);
  });
});
