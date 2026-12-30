import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useVisualFrame } from './use-visual-frame';

/**
 * The console's side of a visual's frame. The regressions this guards: a
 * message from another window taken as the frame's, HTML that is out of date
 * posted in, and a page that never answers left loading for ever.
 */

function Frame({ html }: { html: string }) {
  const { frame, height, state } = useVisualFrame(html, 220);
  return (
    <>
      <iframe ref={frame} title="visual" />
      <output>{`${state} ${height}`}</output>
    </>
  );
}

const says = (source: Window | null, data: unknown) =>
  act(() => window.dispatchEvent(new MessageEvent('message', { source, data })));
const shown = () => screen.getByRole('status').textContent;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('posts the latest HTML to its own frame, and takes only that frame at its word', () => {
  const view = render(<Frame html="<p>one</p>" />);
  view.rerender(<Frame html="<p>two</p>" />);
  const inside = screen.getByTitle<HTMLIFrameElement>('visual').contentWindow as Window;
  const post = vi.spyOn(inside, 'postMessage').mockImplementation(() => {});

  says(inside, { type: 'ready' });
  expect(post).toHaveBeenCalledOnce();
  expect(post.mock.calls[0]?.[0]).toMatchObject({ type: 'render', html: '<p>two</p>' });

  says(window, { type: 'size', height: 500 });
  expect(shown()).toBe('loading 220');
  says(inside, { type: 'size', height: 500 });
  expect(shown()).toBe('ready 500');
});

it('gives up on a page that never answers, and not on one that did', () => {
  render(<Frame html="<p>one</p>" />);
  act(() => vi.advanceTimersByTime(15_000));
  expect(shown()).toBe('failed 220');
  cleanup();

  render(<Frame html="<p>one</p>" />);
  says(screen.getByTitle<HTMLIFrameElement>('visual').contentWindow, { type: 'size', height: 90 });
  act(() => vi.advanceTimersByTime(15_000));
  expect(shown()).toBe('ready 90');
});
