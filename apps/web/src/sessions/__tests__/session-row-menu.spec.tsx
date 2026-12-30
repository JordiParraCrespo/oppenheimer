import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MoveProjectPicker } from '../move-project-picker/move-project-picker';
import { SessionRowMenu } from '../sessions-sidebar/session-row/session-row-menu';

/**
 * Move to project… over a workspace's projects: the pane searches them, so a
 * session reaches the hundredth project as easily as the first. The search
 * sits inside the row's menu, which must not read the typed text as its own
 * typeahead, and a pick moves the session and closes the menu. The project the
 * session is in stays listed, ticked and not a target, so the pane always says
 * where the session is (a pinned row is drawn above its project, not under it).
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

const projects = vi.hoisted(() => [
  { id: 'p1', name: 'Peersyst security', isUnassigned: false },
  { id: 'p2', name: 'Superseo', isUnassigned: false },
  { id: 'p3', name: 'XRP Mobile', isUnassigned: false },
  { id: 'u', name: 'Unassigned', isUnassigned: true },
]);

vi.mock('@oppenheimer/frontend-consumer/react', async () => {
  const { useState } = await import('react');
  return {
    // The API's search, as the double runs it: the name holds the typed text.
    useProjectPicker: () => {
      const [query, search] = useState('');
      const items = projects.filter((row) =>
        (row.isUnassigned ? 'projects.unassigned' : row.name)
          .toLowerCase()
          .includes(query.toLowerCase()),
      );
      return { items, query, search, loading: false, more: 0, failed: null, retry: () => {} };
    },
    // The project past the walk the session is in: its read by id fails.
    useProject: (id: string | undefined) =>
      id === 'p-far'
        ? { data: undefined, isError: true, refetch: refetchCurrent }
        : { data: projects.find((row) => row.id === id) },
  };
});

const refetchCurrent = vi.hoisted(() => vi.fn());

// jsdom draws no layout, so it has no scrollIntoView; the pane calls it on each arrow.
const scrolled = vi.fn();
Element.prototype.scrollIntoView = scrolled;

afterEach(() => {
  cleanup();
  scrolled.mockClear();
});

function renderMenu(currentProjectId: string | null = null) {
  const onMove = vi.fn();
  const onOpenChange = vi.fn();
  render(
    <SessionRowMenu
      open
      onOpenChange={onOpenChange}
      pinned={false}
      onPinChange={() => {}}
      unread={false}
      onUnreadChange={() => {}}
      muted={false}
      onMutedChange={() => {}}
      hidden={false}
      onHiddenChange={() => {}}
      onSelect={() => {}}
      onRename={() => {}}
      onMove={onMove}
      onDelete={() => {}}
      moveList={(onPick) => (
        <MoveProjectPicker
          size="sm"
          current={currentProjectId}
          onPick={(project) => onPick(project.id)}
        />
      )}
    />,
  );
  fireEvent.click(screen.getByText('sessions.sidebar.move'));
  return { onMove, onOpenChange };
}

describe('SessionRowMenu', () => {
  it('narrows the projects as you type and moves the session to the one Enter picks', () => {
    const { onMove, onOpenChange } = renderMenu();
    const search = screen.getByRole('combobox', { name: 'common.search.projects' });

    fireEvent.change(search, { target: { value: 'xrp' } });

    expect(screen.queryByRole('option', { name: 'Superseo' })).toBeNull();
    expect(screen.getByRole('option', { name: 'XRP Mobile' })).toBeTruthy();

    fireEvent.keyDown(search, { key: 'Enter' });

    expect(onMove).toHaveBeenCalledWith('p3');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('tells assistive technology which row Enter will pick, and keeps it in view', () => {
    renderMenu();
    const search = screen.getByRole('combobox', { name: 'common.search.projects' });

    fireEvent.keyDown(search, { key: 'ArrowDown' });

    const row = screen.getByRole('option', { name: 'Superseo' });
    expect(search.getAttribute('aria-activedescendant')).toBe(row.id);
    expect(scrolled.mock.contexts.at(-1)).toBe(row);
  });

  it('says nothing matches rather than showing an empty pane', () => {
    renderMenu();
    fireEvent.change(screen.getByRole('combobox', { name: 'common.search.projects' }), {
      target: { value: 'nope' },
    });

    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByText('common.search.noMatch')).toBeTruthy();
  });

  it('finds the project the session is in, ticked as current, and does not move it there', () => {
    const { onMove, onOpenChange } = renderMenu('p2');
    const search = screen.getByRole('combobox', { name: 'common.search.projects' });

    fireEvent.change(search, { target: { value: 'superseo' } });

    const row = screen.getByRole('option', { name: /Superseo/ });
    expect(row.getAttribute('aria-selected')).toBe('true');
    expect(row.getAttribute('aria-disabled')).toBe('true');
    expect(row.textContent).toContain('sessions.sidebar.moveCurrent');

    fireEvent.click(row);
    fireEvent.keyDown(search, { key: 'Enter' });

    expect(onMove).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('ticks Unassigned for a session in no project, and moves it to any other', () => {
    const { onMove } = renderMenu('u');

    const unassigned = screen.getByRole('option', { name: /projects\.unassigned/ });
    expect(unassigned.getAttribute('aria-selected')).toBe('true');
    expect(unassigned.getAttribute('aria-disabled')).toBe('true');
    expect(
      screen.getByRole('option', { name: 'Superseo' }).getAttribute('aria-disabled'),
    ).toBeNull();

    fireEvent.click(screen.getByRole('option', { name: 'Superseo' }));

    expect(onMove).toHaveBeenCalledWith('p2');
  });

  it('says the project the session is in could not be read, and asks again', () => {
    // A regression dropped it from the pane with nothing said.
    renderMenu('p-far');
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(refetchCurrent).toHaveBeenCalled();
  });

  it("puts the reader's marks on the first level, one click each", () => {
    const onUnreadChange = vi.fn();
    const onMutedChange = vi.fn();
    render(
      <SessionRowMenu
        open
        onOpenChange={() => {}}
        pinned={false}
        onPinChange={() => {}}
        unread={false}
        onUnreadChange={onUnreadChange}
        muted
        onMutedChange={onMutedChange}
        hidden={false}
        onHiddenChange={() => {}}
        onSelect={() => {}}
        onRename={() => {}}
        onMove={() => {}}
        onDelete={() => {}}
        moveList={() => null}
      />,
    );
    // A regression back to a pane would need a click on its title first.
    fireEvent.click(screen.getByText('sessions.sidebar.unmute'));
    expect(onMutedChange).toHaveBeenCalledWith(false);
    fireEvent.click(screen.getByText('sessions.sidebar.markUnread'));
    expect(onUnreadChange).toHaveBeenCalledWith(true);
  });
});
