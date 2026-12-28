import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { useFullscreen } from './use-fullscreen';

function Frame() {
  const { ref, active, pinned, toggle } = useFullscreen<HTMLDivElement>();
  return (
    <div ref={ref} data-testid="frame">
      <button type="button" onClick={toggle}>
        {active ? (pinned ? 'pinned' : 'native') : 'off'}
      </button>
    </div>
  );
}

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(document, 'fullscreenElement');
});

const label = () => screen.getByRole('button').textContent;

/** Breaks if a browser without full screen (Safari on iOS) leaves the reader stuck in the pinned form. */
it('leaves the pinned form on Escape, and on no other key', () => {
  render(<Frame />);
  fireEvent.click(screen.getByRole('button'));
  expect(label()).toBe('pinned');

  fireEvent.keyDown(document.body, { key: 'a' });
  expect(label()).toBe('pinned');
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(label()).toBe('off');
});

/** Breaks if the browser's own way out of full screen leaves the toggle saying it is on. */
it("follows the browser's full-screen element", () => {
  render(<Frame />);
  const show = (element: Element | null) => {
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: element });
    fireEvent(document, new Event('fullscreenchange'));
  };
  show(screen.getByTestId('frame'));
  expect(label()).toBe('native');
  show(null);
  expect(label()).toBe('off');
});
