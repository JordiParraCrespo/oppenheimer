import { accountStorage, activeAccountStore } from '@oppenheimer/frontend-core';
import { rememberFolder } from '@oppenheimer/frontend-web';
import { act, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import { useController } from 'react-hook-form';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useNewSessionForm } from '../screens/new-session/new-session-form/hooks/use-new-session-form';
import { useSearchPick } from '../screens/new-session/new-session-form/hooks/use-search-pick';
import { useSearchFolder } from '../screens/new-session/new-session-form/new-session-folder/hooks/use-search-folder';
import { useLandingPick } from '../screens/new-session/new-session-form/new-session-project/hooks/use-landing-pick';
import { useAutoStart } from '../screens/new-session/new-session-form/new-session-send/hooks/use-auto-start';

// Device-local state is the tab's account's, kept under `<user id>:<key>`.
activeAccountStore.setState({ accountId: 'account-1' });

/**
 * What New session does by itself as it opens, each once: fill the chips the
 * address or the landing project names, and start a terminal asked for. A
 * second run would undo a pick made by hand, or start a second session, so
 * each case takes the condition away and brings it back.
 */

const navigate = vi.hoisted(() => vi.fn());
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));

const homes = vi.hoisted(() => ({ value: {} as Record<string, string> }));
vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useHostFolders: (hostId: string) => ({ data: homes.value[hostId] }),
}));

beforeEach(() => {
  navigate.mockReset();
  homes.value = {};
});
afterEach(() => window.localStorage.clear());

describe('useAutoStart', () => {
  const setup = (requested: boolean, ready: boolean) => {
    const start = vi.fn();
    const hook = renderHook((props) => useAutoStart(props.requested, props.ready, start), {
      initialProps: { requested, ready },
      wrapper: StrictMode,
    });
    return { start, ...hook };
  };

  it('waits for the draft, then takes start off the address before it starts', () => {
    const { start, rerender } = setup(true, false);
    expect(start).not.toHaveBeenCalled();
    rerender({ requested: true, ready: true });
    expect(start).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate.mock.invocationCallOrder[0]).toBeLessThan(
      start.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('starts one session when the draft stops being ready and is again', () => {
    const { start, rerender } = setup(true, true);
    rerender({ requested: true, ready: false });
    rerender({ requested: true, ready: true });
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('starts one session when the address asks again on the same visit', () => {
    const { start, rerender } = setup(true, true);
    rerender({ requested: false, ready: true });
    rerender({ requested: true, ready: true });
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('starts nothing the address did not ask for', () => {
    expect(setup(false, true).start).not.toHaveBeenCalled();
  });
});

describe('useSearchPick', () => {
  const [a, b] = [{ id: 'a' }, { id: 'b' }];
  type Props = { id?: string; items?: { id: string }[]; ready?: boolean };
  const setup = (initialProps: Props) => {
    const pick = vi.fn();
    const hook = renderHook(
      ({ id, items, ready = true }: Props) => useSearchPick(id, items, ready, pick),
      { initialProps },
    );
    return { pick, ...hook };
  };

  it('picks once the list holds the id and everything has settled', () => {
    const { pick, rerender } = setup({ id: 'a' });
    rerender({ id: 'a', items: [b] });
    rerender({ id: 'a', items: [a, b], ready: false });
    expect(pick).not.toHaveBeenCalled();
    rerender({ id: 'a', items: [a, b] });
    expect(pick.mock.calls).toEqual([[a]]);
  });

  it('leaves a later pick alone when a refetch drops the id and brings it back', () => {
    const { pick, rerender } = setup({ id: 'a', items: [a] });
    rerender({ id: 'a', items: [] });
    rerender({ id: 'a', items: [{ ...a }] });
    expect(pick).toHaveBeenCalledTimes(1);
  });

  it('picks each id the address names in turn, one named again included', () => {
    const { pick, rerender } = setup({ id: 'a', items: [a, b] });
    rerender({ id: 'b', items: [a, b] });
    rerender({ id: 'a', items: [a, b] });
    expect(pick.mock.calls).toEqual([[a], [b], [a]]);
  });
});

describe('useLandingPick', () => {
  const items = [{ id: 'a' }, { id: 'b' }];
  const setup = (initial: { landing: string; ready: boolean; named: boolean }) => {
    const pick = vi.fn();
    const hook = renderHook((p) => useLandingPick(p.landing, items, p.ready, p.named, pick), {
      initialProps: initial,
    });
    return { pick, ...hook };
  };

  it('fills from the landing project once, whatever the chip shows after', () => {
    const { pick, rerender } = setup({ landing: 'a', ready: false, named: false });
    expect(pick).not.toHaveBeenCalled();
    rerender({ landing: 'a', ready: true, named: false });
    rerender({ landing: 'b', ready: true, named: false });
    rerender({ landing: 'b', ready: false, named: false });
    rerender({ landing: 'b', ready: true, named: false });
    expect(pick.mock.calls).toEqual([[items[0]]]);
  });

  it('stays decided when the address named a project and then does not', () => {
    const { pick, rerender } = setup({ landing: 'a', ready: true, named: true });
    rerender({ landing: 'a', ready: false, named: false });
    rerender({ landing: 'a', ready: true, named: false });
    expect(pick).not.toHaveBeenCalled();
  });
});

describe('useSearchFolder', () => {
  it('resolves the path once per host, and not again when that host is back', () => {
    const onResolved = vi.fn();
    const { rerender } = renderHook(({ hostId }) => useSearchFolder(hostId, '~/code', onResolved), {
      initialProps: { hostId: 'h1' },
    });
    expect(onResolved).not.toHaveBeenCalled();
    homes.value = { h1: '/home/me' };
    rerender({ hostId: 'h1' });
    expect(onResolved.mock.calls).toEqual([['/home/me/code', '/home/me']]);

    // The second host never answers, so the first one's folder still stands.
    rerender({ hostId: 'h2' });
    rerender({ hostId: 'h1' });
    expect(onResolved).toHaveBeenCalledTimes(1);
  });
});

describe('useNewSessionForm', () => {
  it("takes a picked host's last folder, and keeps the folder when the same host is written again", () => {
    rememberFolder('h2', { path: '/srv/app', home: '/srv' });
    const { result } = renderHook(
      () => {
        const { form } = useNewSessionForm({ hostId: 'h1', path: '/one' });
        // The host chip's own write, which tells the form of the same id again.
        const { field } = useController({ control: form.control, name: 'hostId' });
        return { form, pickHost: field.onChange };
      },
      { wrapper: StrictMode },
    );
    const { setValue, getValues } = result.current.form;
    act(() => {
      result.current.pickHost('h1');
    });
    expect(getValues('folder')).toBe('/one');
    act(() => setValue('hostId', 'h2'));
    expect(getValues('folder')).toBe('/srv/app');
    act(() => setValue('hostId', 'h3'));
    expect(getValues('folder')).toBeNull();
  });

  it('stops remembering picks once the screen is left', () => {
    const { result, unmount } = renderHook(() => useNewSessionForm());
    const { setValue } = result.current.form;
    const kept = () => accountStorage.getItem('oppenheimer.new-session.draft') ?? '';
    act(() => setValue('hostId', 'h1'));
    expect(kept()).toContain('h1');
    unmount();
    setValue('hostId', 'h2');
    expect(kept()).not.toContain('h2');
  });
});
