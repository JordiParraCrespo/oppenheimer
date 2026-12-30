import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useMatches,
} from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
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

/** The shell: a page that is the pane (`full`) renders without the frame, as `AppShell` does. */
function Shell() {
  const full = useMatches({ select: (matches) => matches.at(-1)?.routeId === '/full' });
  return full ? <Outlet /> : <Frame />;
}

let release: () => void = () => {};

function mount() {
  const root = createRootRoute({ component: Shell });
  const list = createRoute({
    getParentRoute: () => root,
    path: '/',
    validateSearch: (search: Record<string, unknown>): { task?: string } =>
      typeof search.task === 'string' ? { task: search.task } : {},
    component: () => <p>list</p>,
  });
  const other = createRoute({
    getParentRoute: () => root,
    path: '/other',
    component: () => <p>other</p>,
  });
  const item = createRoute({
    getParentRoute: () => root,
    path: '/items/$id',
    component: function Item() {
      return <p>item {item.useParams().id}</p>;
    },
  });
  const slow = createRoute({
    getParentRoute: () => root,
    path: '/slow',
    loader: () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    component: () => <p>slow</p>,
  });
  const jumpy = createRoute({
    getParentRoute: () => root,
    path: '/jumpy',
    component: function Jumpy() {
      useEffect(() => screen.getByTestId('scroller').scrollTo({ top: 90 }), []);
      return <p>jumpy</p>;
    },
  });
  const full = createRoute({
    getParentRoute: () => root,
    path: '/full',
    component: () => <p>full</p>,
  });
  const router = createRouter({
    routeTree: root.addChildren([list, other, item, slow, jumpy, full]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  render(<RouterProvider router={router} />);
  return router;
}

describe('useScrollReset', () => {
  const placed: number[] = [];
  const original = Element.prototype.scrollTo;
  let scroller: HTMLElement;
  let router: ReturnType<typeof mount>;

  function scrollTo(top: number) {
    scroller.scrollTop = top;
    fireEvent.scroll(scroller);
  }
  async function go(navigation: () => Promise<void> | void, shows: string) {
    await act(async () => navigation());
    await screen.findByText(shows);
  }

  beforeEach(async () => {
    placed.length = 0;
    Element.prototype.scrollTo = vi.fn(function (
      this: Element,
      options?: ScrollToOptions | number,
    ) {
      const top = typeof options === 'number' ? 0 : (options?.top ?? 0);
      placed.push(top);
      this.scrollTop = top;
    }) as typeof Element.prototype.scrollTo;
    router = mount();
    scroller = await screen.findByTestId('scroller');
    await screen.findByText('list');
  });
  afterEach(() => {
    cleanup();
    Element.prototype.scrollTo = original;
  });

  // Regression: going back to a long list opened it at the top, losing the person's place.
  it('opens a new page at the top and a page gone back to where the person left it', async () => {
    scrollTo(640);
    await go(() => router.navigate({ to: '/other' }), 'other');
    expect(placed.at(-1)).toBe(0);

    await go(() => router.history.back(), 'list');
    expect(placed.at(-1)).toBe(640);
  });

  // Regression: the page opened again by a link (a new history entry) must not inherit the old place.
  it('opens the same page at the top when it is a new visit, not a step back', async () => {
    scrollTo(640);
    await go(() => router.navigate({ to: '/other' }), 'other');
    await go(() => router.navigate({ to: '/' }), 'list');

    expect(placed.at(-1)).toBe(0);
  });

  // Regression: a search param pushed over the board (`?task=`) left its entry with no
  // position, so Back from another page opened the board at the top.
  it('keeps the place across a search param, and restores it on Back after leaving', async () => {
    scrollTo(500);
    const before = placed.length;
    await go(() => router.navigate({ to: '/', search: { task: 't1' } }), 'list');
    expect(placed.length).toBe(before);
    expect(scroller.scrollTop).toBe(500);

    await go(() => router.navigate({ to: '/other' }), 'other');
    await go(() => router.history.back(), 'list');
    expect(placed.at(-1)).toBe(500);
  });

  // Regression: Back between two entries of one route (one item, then another) never placed the scroller.
  it('restores the place when going back between two entries of the same route', async () => {
    await go(() => router.navigate({ to: '/items/$id', params: { id: 'a' } }), 'item a');
    scrollTo(300);
    await go(() => router.navigate({ to: '/items/$id', params: { id: 'b' } }), 'item b');
    scrollTo(80);

    await go(() => router.history.back(), 'item a');
    expect(placed.at(-1)).toBe(300);
  });

  // Regression: while a route still loads, the location is the new entry but the page is the
  // old one, so the old page's place was saved under the new entry, and the new page reopened
  // there on Back.
  it('opens a page that loads before it renders at the top', async () => {
    scrollTo(640);
    let navigation: Promise<void> = Promise.resolve();
    await act(async () => {
      navigation = router.navigate({ to: '/slow' });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await go(async () => {
      release();
      await navigation;
    }, 'slow');
    expect(placed.at(-1)).toBe(0);

    await go(() => router.navigate({ to: '/other' }), 'other');
    await go(() => router.history.back(), 'slow');
    expect(placed.at(-1)).toBe(0);
  });

  // Breaks if the scroller is placed before the page's own effects run.
  it('has the last word over a page that scrolls itself as it opens', async () => {
    await go(() => router.navigate({ to: '/jumpy' }), 'jumpy');
    expect(placed.slice(-2)).toEqual([90, 0]);
  });

  // Regression: opening a full-pane page (an artifact) unmounts the frame, and the frame
  // mounted again on Back took the entry as already placed and opened the list at the top.
  it('restores the place when the frame mounts again on Back', async () => {
    scrollTo(640);
    await go(() => router.navigate({ to: '/full' }), 'full');
    await go(() => router.history.back(), 'list');

    expect(placed.at(-1)).toBe(640);
  });
});
