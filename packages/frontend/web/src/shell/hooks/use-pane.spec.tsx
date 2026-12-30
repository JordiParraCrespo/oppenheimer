import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { type PaneDrop, PaneDropContext, usePaneDrop } from './use-pane';

function Screen({ onFiles }: { onFiles: (files: File[]) => void }) {
  usePaneDrop(onFiles);
  return null;
}

/**
 * Breaks if a drop reaches the handler of an older render (files added to a
 * draft that has moved on), or if a screen that takes over loses the pane to
 * the one leaving.
 */
it("gives a drop to the shown screen's latest handler, and lets the pane go with it", () => {
  let files: Parameters<PaneDrop['setFiles']>[0] = null;
  let takes = false;
  const pane: PaneDrop = {
    setFiles: (next) => {
      files = next;
    },
    setTakesFiles: (on) => {
      takes = on;
    },
  };
  const drop = () => files?.([]);
  const show = (key: string, onFiles: () => void) => (
    <PaneDropContext value={pane}>
      <Screen key={key} onFiles={onFiles} />
    </PaneDropContext>
  );
  const [older, latest, next] = [vi.fn(), vi.fn(), vi.fn()];

  const view = render(show('a', older));
  view.rerender(show('a', latest));
  drop();
  expect(older).not.toHaveBeenCalled();
  expect(latest).toHaveBeenCalledOnce();

  view.rerender(show('b', next));
  drop();
  expect(next).toHaveBeenCalledOnce();
  expect(takes).toBe(true);

  view.unmount();
  expect(files).toBeNull();
  expect(takes).toBe(false);
});
