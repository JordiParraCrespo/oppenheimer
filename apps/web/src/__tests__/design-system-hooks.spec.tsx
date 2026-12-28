// @vitest-environment jsdom
import { useElement, useGlobalEvent } from '@oppenheimer/design-system-web';
import { cleanup, fireEvent, render, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

afterEach(cleanup);

describe('useGlobalEvent', () => {
  it('calls the latest handler, keeps its place in line and stops on null and on leaving', () => {
    const seen: string[] = [];
    const { rerender, unmount } = renderHook(
      ({ say }) => useGlobalEvent('window', 'keydown', say ? () => void seen.push(say) : null),
      { initialProps: { say: 'one' as string | null } },
    );
    const later = () => void seen.push('later');
    window.addEventListener('keydown', later);
    fireEvent.keyDown(window);
    rerender({ say: 'two' });
    fireEvent.keyDown(window);
    expect(seen).toEqual(['one', 'later', 'two', 'later']);

    rerender({ say: null });
    fireEvent.keyDown(window);
    rerender({ say: 'three' });
    unmount();
    fireEvent.keyDown(window);
    window.removeEventListener('keydown', later);
    expect(seen).toEqual(['one', 'later', 'two', 'later', 'later', 'later']);
  });

  it('hears an event before the element does when it captures', () => {
    const seen: string[] = [];
    renderHook(() =>
      useGlobalEvent('document', 'keydown', () => void seen.push('document'), { capture: true }),
    );
    const { getByRole } = render(
      <button type="button" onKeyDown={() => seen.push('button')}>
        Go
      </button>,
    );
    fireEvent.keyDown(getByRole('button'));
    expect(seen).toEqual(['document', 'button']);
  });
});

describe('useElement', () => {
  function Box({ mode, tick, log }: { mode: string; tick: number; log: string[] }) {
    const ref = useElement<HTMLDivElement>(
      (element) => {
        log.push(`attach ${element.id} ${mode}`);
        return () => void log.push(`let go ${mode}`);
      },
      [mode, log],
    );
    return (
      <div id="box" ref={ref}>
        {tick}
      </div>
    );
  }

  it('attaches once per element and dep, letting go of the last first', () => {
    const log: string[] = [];
    const { rerender, unmount } = render(<Box mode="a" tick={1} log={log} />);
    rerender(<Box mode="a" tick={2} log={log} />);
    expect(log).toEqual(['attach box a']);
    rerender(<Box mode="b" tick={2} log={log} />);
    unmount();
    expect(log).toEqual(['attach box a', 'let go a', 'attach box b', 'let go b']);
  });

  it('is left with one attached under StrictMode', () => {
    const log: string[] = [];
    render(<Box mode="a" tick={1} log={log} />, { wrapper: StrictMode });
    const open = log.filter((line) => line.startsWith('attach')).length;
    expect(open - log.filter((line) => line.startsWith('let go')).length).toBe(1);
  });
});
