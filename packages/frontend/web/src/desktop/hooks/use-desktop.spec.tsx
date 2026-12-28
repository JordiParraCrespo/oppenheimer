import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DesktopChannel, DesktopViewState } from '../lib/desktop-channel';
import { useDesktop } from './use-desktop';

/**
 * The life of a desktop's connection. The regressions this guards: a socket
 * left open after the screen goes (or one that answers after it went), a
 * retry that dials over the last one, and noVNC drawing somewhere else.
 */

const built = vi.hoisted(() => [] as { target: Element; disconnect: () => void }[]);
vi.mock('../lib/load-novnc', () => ({
  loadRfb: async () =>
    class extends EventTarget {
      disconnect = vi.fn();
      constructor(readonly target: Element) {
        super();
        built.push(this);
      }
    },
}));
vi.mock('../lib/host-pointer', () => ({
  HostPointerOverlay: class {
    setWatching() {}
    setPointer() {}
    setShape() {}
    dispose() {}
  },
}));

function fakeChannel() {
  let tell: (state: DesktopViewState) => void = () => {};
  const channel = {
    readyState: 'open',
    onState: (listener) => {
      tell = listener;
      return () => {};
    },
    onPointer: () => () => {},
    setControl: vi.fn(),
    close: vi.fn(),
  } satisfies DesktopChannel;
  return { channel, say: (state: DesktopViewState) => tell(state) };
}

function Desktop({ connect }: { connect: () => Promise<DesktopChannel> }) {
  const { screenRef, pointerRef, state, retry } = useDesktop(connect);
  return (
    <>
      <div ref={screenRef} data-testid="screen" />
      <canvas ref={pointerRef} />
      <button type="button" onClick={retry}>
        {state.status}
      </button>
    </>
  );
}

beforeEach(() => {
  built.length = 0;
});
afterEach(cleanup);

it('draws into the screen, and closes the connection when it goes', async () => {
  const { channel, say } = fakeChannel();
  const view = render(<Desktop connect={async () => channel} />);
  await act(async () => {});
  expect(built.map((rfb) => rfb.target)).toEqual([screen.getByTestId('screen')]);

  act(() => say({ status: 'live', control: false, refusal: null }));
  expect(screen.getByRole('button').textContent).toBe('live');

  view.unmount();
  expect(built[0]?.disconnect).toHaveBeenCalledOnce();
  expect(channel.close).toHaveBeenCalledOnce();
});

it('closes a channel that answers after the screen went', async () => {
  const { channel } = fakeChannel();
  let answer: (channel: DesktopChannel) => void = () => {};
  const view = render(<Desktop connect={() => new Promise((done) => (answer = done))} />);
  await act(async () => {});
  view.unmount();
  await act(async () => answer(channel));

  expect(channel.close).toHaveBeenCalledOnce();
  expect(built).toHaveLength(0);
});

it('dials again on retry, once the last connection is closed', async () => {
  const dials = [fakeChannel().channel, fakeChannel().channel];
  const connect = vi.fn(async () => dials[connect.mock.calls.length - 1] as DesktopChannel);
  render(<Desktop connect={connect} />);
  await act(async () => {});
  await act(async () => screen.getByRole('button').click());

  expect(connect).toHaveBeenCalledTimes(2);
  expect(dials[0]?.close).toHaveBeenCalledOnce();
  expect(dials[1]?.close).not.toHaveBeenCalled();
  expect(built).toHaveLength(2);
});
