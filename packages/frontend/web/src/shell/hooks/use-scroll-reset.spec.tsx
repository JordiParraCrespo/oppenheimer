import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useScrollReset } from './use-scroll-reset';

function Frame() {
  const scroller = useScrollReset<HTMLDivElement>('narrow');
  return (
    <div ref={scroller} data-testid="scroller">
      <Outlet />
    </div>
  );
}

function mount() {
  const root = createRootRoute({ component: Frame });
  const list = createRoute({ getParentRoute: () => root, path: '/', component: () => <p>list</p> });
  const detail = createRoute({
    getParentRoute: () => root,
    path: '/item',
    component: () => <p>item</p>,
  });
  const router = createRouter({
    routeTree: root.addChildren([list, detail]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  render(<RouterProvider router={router} />);
  return router;
}

describe('useScrollReset', () => {
  const placed: number[] = [];
  const original = Element.prototype.scrollTo;

  beforeEach(() => {
    placed.length = 0;
    Element.prototype.scrollTo = vi.fn(function (
      this: Element,
      options?: ScrollToOptions | number,
    ) {
      const top = typeof options === 'number' ? 0 : (options?.top ?? 0);
      placed.push(top);
      this.scrollTop = top;
    }) as typeof Element.prototype.scrollTo;
  });
  afterEach(() => {
    cleanup();
    Element.prototype.scrollTo = original;
  });

  // Regression: going back to a long list opened it at the top, losing the person's place.
  it('opens a new page at the top and a page gone back to where the person left it', async () => {
    const router = mount();
    const scroller = await screen.findByTestId('scroller');
    await screen.findByText('list');

    scroller.scrollTop = 640;
    fireEvent.scroll(scroller);

    await act(() => router.navigate({ to: '/item' }));
    await screen.findByText('item');
    expect(placed.at(-1)).toBe(0);

    await act(async () => router.history.back());
    await screen.findByText('list');
    expect(placed.at(-1)).toBe(640);
  });

  // Regression: the item opened again by a link (a new history entry) must not inherit the old place.
  it('opens the same page at the top when it is a new visit, not a step back', async () => {
    const router = mount();
    const scroller = await screen.findByTestId('scroller');
    await screen.findByText('list');

    scroller.scrollTop = 640;
    fireEvent.scroll(scroller);
    await act(() => router.navigate({ to: '/item' }));
    await screen.findByText('item');
    await act(() => router.navigate({ to: '/' }));
    await screen.findByText('list');

    expect(placed.at(-1)).toBe(0);
  });
});
