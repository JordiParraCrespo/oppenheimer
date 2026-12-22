import type { SessionEntity } from '@oppenheimer/frontend-consumer';
import { projectEntity, sessionEntity } from '@oppenheimer/frontend-consumer/testing';
import { activeAccountStore } from '@oppenheimer/frontend-core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionSelectionContext, useSessionSelectionStore } from '../hooks/use-session-selection';
import { SessionRow } from '../sections/session-row';

/**
 * What a sidebar row's menu writes, picked from the menu itself: a pick wired
 * to nothing, or to the wrong session, closes the menu as if it had worked.
 * The tab's menu is held by `session-tabs.spec.tsx`.
 */

// Device-local state is the tab's account's, kept under `<user id>:<key>`.
activeAccountStore.setState({ accountId: 'account-1' });

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

const writes = vi.hoisted(() => ({ mute: vi.fn(), hide: vi.fn(), move: vi.fn() }));

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useSetSessionsMuted: () => ({ mutate: writes.mute }),
  useSetSessionHidden: () => ({ mutate: writes.hide }),
  useMoveSession: () => ({ mutate: writes.move }),
  useProjectsSnapshot: () => () => [],
  useRenameSession: () => ({ mutate: vi.fn() }),
  useAcknowledgeSessionReport: () => ({ mutate: vi.fn() }),
}));

// The row's frame drags, which jsdom cannot lay out: its menu and right-click are what is held here.
vi.mock('@oppenheimer/design-system-web', async (original) => ({
  ...(await original<typeof import('@oppenheimer/design-system-web')>()),
  SortableSessionItem: ({
    name,
    action,
    onContextMenu,
  }: {
    name: string;
    action?: ReactNode;
    onContextMenu?: (event: React.MouseEvent) => void;
  }) => (
    <>
      <button type="button" onContextMenu={onContextMenu}>
        {name}
      </button>
      {action}
    </>
  ),
}));

vi.mock('@tanstack/react-router', () => ({
  Link: () => null,
  useRouterState: () => false,
}));

// Its search is held by `session-row-menu.spec.tsx`; this one offers one project.
vi.mock('../sections/move-project-picker', () => ({
  MoveProjectPicker: ({ onPick }: { onPick: (project: unknown) => void }) => (
    <button type="button" onClick={() => onPick(projectEntity('Console'))}>
      Console
    </button>
  ),
}));

afterEach(() => {
  cleanup();
  for (const write of Object.values(writes)) write.mockReset();
});

/** The row where the sidebar draws it: under the list's selection, with nothing picked. */
function Row({ session }: { session: SessionEntity }) {
  const selection = useSessionSelectionStore([session.id]);
  return (
    <SessionSelectionContext value={selection}>
      <SessionRow
        session={session}
        now={0}
        dragDisabled
        onShare={() => {}}
        onDelete={() => {}}
        onWrite={() => {}}
      />
    </SessionSelectionContext>
  );
}

async function pick(item: string, session = sessionEntity({ id: 's1', name: 'Fix login' })) {
  render(<Row session={session} />);
  fireEvent.contextMenu(screen.getByRole('button', { name: 'Fix login' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
}

describe("a session row's menu", () => {
  it('mutes and unmutes its session', async () => {
    await pick('sessions.sidebar.mute');
    expect(writes.mute.mock.calls).toEqual([[{ ids: ['s1'], muted: true }]]);

    cleanup();
    await pick(
      'sessions.sidebar.unmute',
      sessionEntity({ id: 's1', name: 'Fix login', muted: true }),
    );
    expect(writes.mute).toHaveBeenLastCalledWith({ ids: ['s1'], muted: false });
  });

  it('hides its session', async () => {
    await pick('sessions.sidebar.hide');
    expect(writes.hide.mock.calls).toEqual([[{ id: 's1', hidden: true }]]);
  });

  it('moves its session to the project picked', async () => {
    await pick('sessions.sidebar.move');
    fireEvent.click(await screen.findByRole('button', { name: 'Console' }));
    expect(writes.move.mock.calls).toEqual([[{ id: 's1', projectId: 'Console' }]]);
  });
});
