import { ProjectEntity } from '@oppenheimer/frontend-consumer';
import { projectEntity, sessionEntity } from '@oppenheimer/frontend-consumer/testing';
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useSessionMenuWrites } from '../hooks/use-session-menu-writes';

/**
 * What a session's menu says once a write lands, the same from its sidebar
 * row and its tab. The writes are the product package's, mocked here: each
 * mock keeps the options it was given, so a test can settle it.
 */

type Settle = {
  onSuccess: (result: unknown, input: unknown) => void;
  onError: (error: Error) => void;
};
const settle = vi.hoisted(() => ({}) as Record<'mute' | 'move' | 'hide', Settle>);
const sent = vi.hoisted(() => ({ mute: vi.fn(), move: vi.fn(), hide: vi.fn() }));
const walked = vi.hoisted(() => ({ projects: [] as unknown[] }));
const notifySuccess = vi.hoisted(() => vi.fn());

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

vi.mock('@oppenheimer/frontend-web', () => ({ notifySuccess }));

vi.mock('@oppenheimer/frontend-consumer/react', () => {
  const write = (name: 'mute' | 'move' | 'hide') => (options: Settle) => {
    settle[name] = options;
    return { mutate: sent[name] };
  };
  return {
    useSetSessionsMuted: write('mute'),
    useMoveSession: write('move'),
    useSetSessionHidden: write('hide'),
    useProjectsSnapshot: () => () => walked.projects,
  };
});

const session = sessionEntity({ id: 's1', name: 'Fix login' });

/** A project named apart from its id, so a message that said the id would show. */
const projectNamed = (id: string, name: string) =>
  new ProjectEntity(id, name, id, false, null, null, [], session.createdAt, session.createdAt);

function writes() {
  const onWrite = vi.fn();
  const { result } = renderHook(() => useSessionMenuWrites(onWrite));
  return { onWrite, menu: result.current };
}

beforeEach(() => {
  notifySuccess.mockReset();
  for (const write of Object.values(sent)) write.mockReset();
  walked.projects = [];
});

describe('useSessionMenuWrites', () => {
  it('sends each write for the session its menu is of, with what was picked', () => {
    const { menu } = writes();
    menu.setMuted(session, true);
    menu.setHidden(session, true);
    menu.move(session, 'Console');

    expect(sent.mute.mock.calls).toEqual([[{ ids: ['s1'], muted: true }]]);
    expect(sent.hide.mock.calls).toEqual([[{ id: 's1', hidden: true }]]);
    expect(sent.move.mock.calls).toEqual([[{ id: 's1', projectId: 'Console' }]]);
  });

  it('names the project picked, even one the walk of projects never reached', () => {
    const { menu, onWrite } = writes();
    menu.pickProject(projectNamed('p9', 'Far away'));
    settle.move.onSuccess(session, { projectId: 'p9' });

    expect(notifySuccess).toHaveBeenCalledWith('sessionMoved', {
      name: 'Fix login',
      project: 'Far away',
    });
    expect(onWrite).toHaveBeenCalledWith(null);
  });

  it('names the project a move landed in, not a later pick', () => {
    // Not the first the walk holds.
    walked.projects = [projectEntity('Relay'), projectNamed('p2', 'Console')];
    const { menu } = writes();
    menu.pickProject(projectEntity('Runner'));
    settle.move.onSuccess(session, { projectId: 'p2' });

    expect(notifySuccess).toHaveBeenCalledWith('sessionMoved', {
      name: 'Fix login',
      project: 'Console',
    });
  });

  it("says Unassigned in the reader's language", () => {
    const { menu } = writes();
    menu.pickProject(projectEntity('unassigned'));
    settle.move.onSuccess(session, { projectId: 'unassigned' });

    expect(notifySuccess).toHaveBeenCalledWith('sessionMoved', {
      name: 'Fix login',
      project: 'projects.unassigned',
    });
  });

  it('hands every refusal to the screen, with no toast', () => {
    const { onWrite } = writes();
    const refused = new Error('refused');
    settle.move.onError(refused);
    settle.hide.onError(refused);
    settle.mute.onError(refused);
    // A mute answers per session: a refused one comes back as its reason.
    settle.mute.onSuccess({ reason: refused }, undefined);

    expect(onWrite.mock.calls).toEqual([[refused], [refused], [refused], [refused]]);
    expect(notifySuccess).not.toHaveBeenCalled();
  });

  it('says whether the session was hidden or shown, and clears an earlier refusal', () => {
    const { onWrite } = writes();
    settle.hide.onSuccess(session, { hidden: true });
    settle.hide.onSuccess(session, { hidden: false });

    expect(notifySuccess.mock.calls).toEqual([
      ['sessionHidden', { name: 'Fix login' }],
      ['sessionShown', { name: 'Fix login' }],
    ]);
    expect(onWrite.mock.calls).toEqual([[null], [null]]);
  });
});
