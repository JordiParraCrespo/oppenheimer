import { accountStorage, activeAccountStore } from '@oppenheimer/frontend-core';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { type ReactNode, useSyncExternalStore } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConsoleDialogProvider } from '@/lib/console';
import {
  newSessionName,
  newSessionTask,
  setNewSessionName,
  setNewSessionTask,
} from '../lib/new-session-task';
import { NewSessionForm } from '../sections/new-session-form';

// Device-local state is the tab's account's, kept under `<user id>:<key>`.
activeAccountStore.setState({ accountId: 'account-1' });

/**
 * New session's render budget across its three clocks: a pick renders the
 * chip picked, a list settle the chip drawing it, a keystroke neither. It
 * guards against a draft in section state, where an effort pick re-rendered
 * the host chip, the repository picker and the branch pane.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  // The kit's i18n concern registers itself on import.
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

/** The address New session opens on; a test that needs `?start=true` sets it before rendering. */
const search = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
  useSearch: () => search.value,
}));

const renders = vi.hoisted(() => new Map<string, number>());
const prepared = vi.hoisted(() => vi.fn());
const created = vi.hoisted(() => vi.fn());
/** The options the send handed `useCreateSession`, so a test can answer as the API would. */
type CreateOptions = {
  onSuccess?: (session: { id: string }, variables: { input: { prompt?: string } }) => void;
};
const createOptions = vi.hoisted(() => ({ current: null }) as { current: null | CreateOptions });

vi.mock('../components/project-select', () => ({
  ProjectSelect: chip('project', 'project-1', { far: 'project-far' }),
}));
// The place chip holds the host and where on it: `host` picks one, `where` a folder.
vi.mock('../components/place-select', () => ({
  PlaceSelect: ({
    onHostChange,
    onPlaceChange,
  }: {
    onHostChange: (value: string) => void;
    onPlaceChange: (value: string) => void;
  }) => {
    renders.set('place', (renders.get('place') ?? 0) + 1);
    return (
      <>
        <button type="button" onClick={() => onHostChange('host-2')}>
          host
        </button>
        <button type="button" onClick={() => onPlaceChange('folder')}>
          where
        </button>
      </>
    );
  },
}));
vi.mock('../components/repository-branch-select', () => ({
  RepositoryBranchSelect: chip('repositories', [{ id: 'installation-1:42', branch: 'main' }], {
    // A row whose key no longer parses: `toCheckouts` drops it from the body.
    stale: [{ id: 'installation-1:gone', branch: 'main' }],
  }),
}));
// The kit's launch pickers: the branch chip, the permission menu and the
// engine button, which holds the effort too (its `effort` button picks a level).
vi.mock('@oppenheimer/frontend-web', async (original) => {
  const Agent = chip(
    'agent',
    { agent: 'codex', model: null },
    { shell: { agent: 'shell', model: null } },
  );
  return {
    ...(await original<typeof import('@oppenheimer/frontend-web')>()),
    BranchSelect: chip('branch', 'develop'),
    FolderSelect: ({ children }: { children: ReactNode }) => {
      renders.set('folder', (renders.get('folder') ?? 0) + 1);
      return <>{children}</>;
    },
    PermissionSelect: chip('permission', 'ask'),
    AgentSelect: (props: {
      onValueChange: (value: unknown) => void;
      effort: unknown;
      onEffortChange: (value: string) => void;
    }) => (
      <>
        <Agent onValueChange={props.onValueChange} />
        {props.effort ? (
          <button type="button" onClick={() => props.onEffortChange('high')}>
            effort
          </button>
        ) : null}
      </>
    ),
  };
});
// The folder chip (in the kit mock above) draws its popup's body as it is
// given; the body is the section that reads the host, stubbed to a button
// that uses one folder.
vi.mock('../sections/new-session-folder-browser', () => ({
  NewSessionFolderBrowser: ({ onUse }: { onUse: (path: string, home: string) => void }) => (
    <button type="button" onClick={() => onUse('/home/me/code/atlas', '/home/me')}>
      folder:use
    </button>
  ),
}));

/**
 * The reads, from a store the test can settle. `useSyncExternalStore` is what
 * TanStack Query's own observers use, so a settle here re-renders exactly the
 * components that called the hook, as a real one would.
 */
const { SETTLED_PICKER, UNREAD_PROJECT } = vi.hoisted(() => ({
  SETTLED_PICKER: {
    search: () => undefined,
    query: '',
    items: [],
    more: 0,
    loading: false,
    failed: null,
    retry: () => undefined,
  },
  UNREAD_PROJECT: { data: undefined, isError: false },
}));

const reads = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  let state = {
    hosts: [] as {
      id: string;
      details?: { startsCloud: { 'claude-code': boolean | null; codex: boolean | null } };
    }[],
    projects: [] as unknown[],
    /** Why the walk of every project ended before its last page, or null. */
    stoppedShort: null as Error | null,
    /** The picker's answer to what is typed. */
    picked: [] as unknown[],
  };
  return {
    get: () => state,
    set(next: typeof state) {
      state = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
});

/** A project read by id that fails: the one `failing` names, the same object each render. */
const projectRead = vi.hoisted(() => ({
  failing: undefined as string | undefined,
  failed: {
    data: undefined,
    isError: true,
    isPending: false,
    error: new Error('network down'),
    refetch: vi.fn(),
  },
}));

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  // Each hook subscribes to its own slice, as a query observer subscribes to
  // its own key: settling the hosts must not look like a change to the projects.
  useProjects: (options?: { select?: (projects: unknown[]) => unknown }) => {
    const data = useSyncExternalStore(reads.subscribe, () =>
      options?.select ? options.select(reads.get().projects) : reads.get().projects,
    );
    return { data, isPending: false };
  },
  useProjectsSnapshot: () => () => reads.get().projects,
  // Each list read writes its projects to the detail this reads.
  useProjectSnapshot: () => (id: string) =>
    [...reads.get().projects, ...reads.get().picked].find(
      (project) => (project as { id: string }).id === id,
    ),
  useProjectsStoppedShort: () =>
    useSyncExternalStore(reads.subscribe, () => reads.get().stoppedShort),
  // What the consumer's snapshot answers: gone only once the walk answered whole.
  useProjectGoneSnapshot: () => (id: string) =>
    reads.get().stoppedShort === null &&
    !reads.get().projects.some((project) => (project as { id: string }).id === id),
  // The chip's search answers once, with nothing typed: the same object each render.
  useProjectPicker: () => {
    const picked = useSyncExternalStore(reads.subscribe, () => reads.get().picked);
    return picked.length ? { ...SETTLED_PICKER, items: picked } : SETTLED_PICKER;
  },
  useProject: (id: string | undefined) =>
    id !== undefined && id === projectRead.failing ? projectRead.failed : UNREAD_PROJECT,
  // Applies `select` inside the subscription, as a query observer does, so a
  // reader that selects a boolean re-renders only when the boolean flips.
  useHosts: (options?: {
    select?: (
      hosts: {
        id: string;
        details?: { startsCloud: { 'claude-code': boolean | null; codex: boolean | null } };
      }[],
    ) => unknown;
  }) => {
    const data = useSyncExternalStore(reads.subscribe, () =>
      options?.select ? options.select(reads.get().hosts) : reads.get().hosts,
    );
    return { data, isPending: false };
  },
  useHostsSnapshot: () => () => reads.get().hosts,
  useInstallations: () => ({ data: [], isPending: false }),
  useInstallationRepositoriesFor: () => ({ repositories: [], isPending: false }),
  useRepositoryBranchesFor: () => ({
    byRepository: new Map(),
    more: new Map(),
    isPending: false,
    searchBranches: () => {},
  }),
  useStartInstallation: () => ({ mutate: vi.fn(), isPending: false, error: null, reset: vi.fn() }),
  useRefreshInstallations: () => vi.fn(),
  usePrepareSession: () => ({ mutate: prepared }),
  useHostFolders: () => ({ data: undefined, isPending: true, error: null }),
  // Called once per render of NewSessionSend, so it doubles as that section's count.
  useCreateSession: (options: CreateOptions) => {
    createOptions.current = options;
    renders.set('send', (renders.get('send') ?? 0) + 1);
    return {
      mutate: created,
      reset: vi.fn(),
      isPending: false,
      isError: false,
      error: null,
      submittedAt: 0,
    };
  },
  useUploadSessionAttachment: () => ({
    mutateAsync: vi.fn(),
    reset: vi.fn(),
    isPending: false,
    error: null,
    submittedAt: 0,
  }),
  useVoiceDictation: () => ({ available: false, transcribe: vi.fn() }),
  // No server key for cloud agents here: the composer is a host's.
  useCloudAgentStatus: () => ({ data: undefined, isPending: false }),
  useCloudAgentModels: () => ({ data: [], isPending: false }),
  useStartCloudSession: () => ({
    mutate: vi.fn(),
    reset: vi.fn(),
    isPending: false,
    isError: false,
    error: null,
    submittedAt: 0,
  }),
}));

vi.mock('@oppenheimer/frontend-core/react', () => ({
  useDeploymentCapabilities: () => ({ data: null, isPending: false }),
  useFeatureFlag: () => false,
  useErrorMessage: () => (_error: unknown, fallback: string) => ({ message: fallback }),
  lastFailure: () => ({ error: null, index: -1, dismiss: vi.fn() }),
}));

const PROJECTS = [
  {
    id: 'project-1',
    name: 'Wallet',
    defaultHostId: null,
    defaultAgent: null,
    defaultRepositories: [],
    repositories: [],
  },
];

/**
 * A chip stub: counts its renders and picks `pick` when pressed. Each of
 * `others` is one more button, named `<name>:<key>`, that picks its value.
 */
function chip(name: string, pick: unknown, others: Record<string, unknown> = {}) {
  return function Chip({
    onValueChange,
    failure,
  }: {
    onValueChange: (value: unknown) => void;
    failure?: ReactNode;
  }) {
    renders.set(name, (renders.get(name) ?? 0) + 1);
    return (
      <>
        {failure}
        <button type="button" onClick={() => onValueChange(pick)}>
          {name}
        </button>
        {Object.entries(others).map(([key, value]) => (
          <button key={key} type="button" onClick={() => onValueChange(value)}>
            {`${name}:${key}`}
          </button>
        ))}
      </>
    );
  };
}

function rendered(): string[] {
  const names = [...renders.keys()].filter((name) => (renders.get(name) ?? 0) > 0).sort();
  renders.clear();
  return names;
}

beforeEach(() => {
  search.value = {};
  window.localStorage.clear();
  setNewSessionTask('');
  setNewSessionName('');
  reads.set({ hosts: [], projects: PROJECTS, stoppedShort: null, picked: [] });
  renderForm();
  rendered();
});

/**
 * The form as the app mounts it. The console's dialog owner sits above the
 * composer in the app; here it holds nothing, so the chips can ask for a
 * dialog and none opens.
 */
function renderForm() {
  render(
    <ConsoleDialogProvider>
      <NewSessionForm />
    </ConsoleDialogProvider>,
  );
}

afterEach(() => {
  cleanup();
  projectRead.failing = undefined;
  projectRead.failed.refetch.mockClear();
});

/** The task's box: the one text area, beside the name field's input. */
function taskField(): HTMLTextAreaElement {
  const [field] = screen
    .getAllByRole('textbox')
    .filter((each): each is HTMLTextAreaElement => each instanceof HTMLTextAreaElement);
  if (!field) throw new Error('no task field');
  return field;
}

/** The project picker answers with the workspace's projects. */
function offerProjects() {
  act(() => reads.set({ ...reads.get(), picked: PROJECTS }));
}

/** What every session started here needs, beside its place. */
function fillRequired() {
  offerProjects();
  fireEvent.click(screen.getByRole('button', { name: 'project' }));
  nameField('Release blockers');
}

function nameField(value: string) {
  const field = screen.getByRole('textbox', { name: 'sessions.new.name.label' });
  fireEvent.change(field, { target: { value } });
  return field;
}

describe('NewSessionForm', () => {
  it('renders only the engine button when an effort is picked', () => {
    fireEvent.click(screen.getByRole('button', { name: 'effort' }));
    expect(rendered()).toEqual(['agent']);
  });

  it('renders only the permission chip when a level is picked', () => {
    fireEvent.click(screen.getByRole('button', { name: 'permission' }));
    expect(rendered()).toEqual(['permission']);
  });

  it('renders only the place chip and the send gate when a host is picked', () => {
    fireEvent.click(screen.getByRole('button', { name: 'host' }));
    expect(rendered()).toEqual(['place', 'send']);
  });

  /**
   * The branch chip reads the same field, and appears for a lone repository;
   * the send gate opens, since a session needs a repository.
   */
  it('renders the repository and branch chips and the send gate when a repository is picked', () => {
    fireEvent.click(screen.getByRole('button', { name: 'repositories' }));
    expect(rendered()).toEqual(['branch', 'repositories', 'send']);
  });

  /**
   * The host is asked to get the repository ready as soon as the draft names
   * both, and once: a second pick of the same ones asks nothing more.
   */
  it('asks the host to prepare the repository once a host and a repository are picked', () => {
    prepared.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'host' }));
    expect(prepared).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'repositories' }));
    fireEvent.click(screen.getByRole('button', { name: 'repositories' }));
    expect(prepared).toHaveBeenCalledTimes(1);
    expect(prepared).toHaveBeenCalledWith({
      hostId: 'host-2',
      checkouts: [{ installationId: 'installation-1', githubRepoId: 42, baseBranch: 'main' }],
    });
  });

  /** An agent switch decides which foot controls exist, so those two redraw. */
  // The permission chip watches only whether it draws its menu, which both
  // agents do: it redraws when that answer changes, not on every agent pick.
  it('renders the engine alone when the agent changes and the permission menu stays', () => {
    fireEvent.click(screen.getByRole('button', { name: 'agent' }));
    expect(rendered()).toEqual(['agent']);
  });

  /** The project chip reads the hosts for its prefill at pick time, not by subscribing. */
  it('renders only the place chip when the host list settles', () => {
    act(() =>
      reads.set({
        ...reads.get(),
        hosts: [{ id: 'host-1', details: { startsCloud: { 'claude-code': null, codex: null } } }],
      }),
    );
    expect(rendered()).toEqual(['place']);
  });

  /** The send reads the projects when it sends, so a refetch never reaches the composer. */
  it('renders only the project chip when the project list settles', () => {
    act(() => reads.set({ ...reads.get(), projects: [...PROJECTS] }));
    expect(rendered()).toEqual(['project']);
  });

  it('renders no chip while a name is being typed', () => {
    const name = screen.getByRole('textbox', { name: 'sessions.new.name.label' });
    fireEvent.change(name, { target: { value: 'C' } });
    fireEvent.change(name, { target: { value: 'Checkout' } });
    expect(rendered()).toEqual([]);
  });

  it('draws no focus outline on pointer click or keyboard focus', () => {
    const name = screen.getByRole('textbox', { name: 'sessions.new.name.label' });
    const label = name.closest('label');
    if (!label) throw new Error('Expected wrapping label');

    fireEvent.pointerDown(name);
    fireEvent.focus(name);
    expect(label.className).not.toContain('outline-2');

    fireEvent.blur(name);
    fireEvent.keyDown(window, { key: 'Tab' });
    fireEvent.focus(name);
    expect(label.className).not.toContain('outline-2');
  });

  it('shows the translucent pill background only once a non-blank name is typed', () => {
    const name = screen.getByRole('textbox', { name: 'sessions.new.name.label' });
    const label = name.closest('label');
    if (!label) throw new Error('Expected wrapping label');

    expect(label.className).not.toContain('bg-hover-surface');

    fireEvent.change(name, { target: { value: '   ' } });
    expect(label.className).not.toContain('bg-hover-surface');

    fireEvent.change(name, { target: { value: 'Fix login' } });
    expect(label.className).toContain('bg-hover-surface');

    fireEvent.change(name, { target: { value: '' } });
    expect(label.className).not.toContain('bg-hover-surface');
    expect(rendered()).toEqual([]);
  });

  /**
   * The name is kept with the task while the screen is away: a remount finds
   * it, as it finds the task.
   */
  it('keeps a typed name when New session is left and opened again', () => {
    fireEvent.change(screen.getByRole('textbox', { name: 'sessions.new.name.label' }), {
      target: { value: 'Release blockers' },
    });
    cleanup();
    renderForm();
    expect(screen.getByRole('textbox', { name: 'sessions.new.name.label' })).toHaveProperty(
      'value',
      'Release blockers',
    );
  });

  it('renders no chip while the task is being typed', () => {
    const textarea = taskField();
    fireEvent.change(textarea, { target: { value: 'F' } });
    fireEvent.change(textarea, { target: { value: 'Fix' } });
    expect(rendered()).toEqual([]);
  });

  /** The send gate: a host still in the workspace and one repository the body can carry. */
  describe('the send gate', () => {
    function composer() {
      return {
        field: taskField(),
        send: screen.getByRole<HTMLButtonElement>('button', { name: 'sessions.new.composer.send' }),
      };
    }

    beforeEach(() => {
      act(() =>
        reads.set({
          ...reads.get(),
          hosts: [{ id: 'host-2', details: { startsCloud: { 'claude-code': null, codex: null } } }],
        }),
      );
      fireEvent.click(screen.getByRole('button', { name: 'host' }));
      fireEvent.change(composer().field, { target: { value: 'Fix the build' } });
    });

    it('holds the field and the send button until a repository is picked', () => {
      expect(composer().field.disabled).toBe(true);
      expect(composer().send.disabled).toBe(true);

      fireEvent.click(screen.getByRole('button', { name: 'repositories' }));
      expect(composer().field.disabled).toBe(false);
      expect(composer().send.disabled).toBe(false);
    });

    it('stays shut for a pick the request would drop', () => {
      fireEvent.click(screen.getByRole('button', { name: 'repositories:stale' }));
      expect(composer().field.disabled).toBe(true);
      expect(composer().send.disabled).toBe(true);
    });
  });

  it('remembers a pick for the next visit, the permission level and the place included', () => {
    fireEvent.click(screen.getByRole('button', { name: 'effort' }));
    fireEvent.click(screen.getByRole('button', { name: 'permission' }));
    fireEvent.click(screen.getByRole('button', { name: 'where' }));

    const stored = JSON.parse(accountStorage.getItem('oppenheimer.new-session.draft') ?? '{}');
    expect(stored.efforts).toEqual({ 'claude-code': 'high' });
    expect(stored.permission).toBe('ask');
    expect(stored.where).toBe('folder');
  });

  /**
   * Where the session runs decides which chips the band holds: a pick
   * redraws the band, not the composer, which waits for a folder.
   */
  describe('a folder on the host', () => {
    beforeEach(() => {
      act(() =>
        reads.set({
          ...reads.get(),
          hosts: [{ id: 'host-2', details: { startsCloud: { 'claude-code': null, codex: null } } }],
        }),
      );
      rendered();
    });

    it('swaps the repository and branch chips for the folder chip, and leaves the composer and the project', () => {
      fireEvent.click(screen.getByRole('button', { name: 'where' }));

      expect(rendered()).toEqual(['folder', 'place']);
      expect(screen.queryByRole('button', { name: 'repositories' })).toBeNull();
    });

    it('renders only the folder chip and the send gate when a folder is used', () => {
      fireEvent.click(screen.getByRole('button', { name: 'where' }));
      fireEvent.click(screen.getByRole('button', { name: 'host' }));
      rendered();

      fireEvent.click(screen.getByRole('button', { name: 'folder:use' }));
      expect(rendered()).toEqual(['folder', 'send']);
    });

    it('opens the gate on a host and a folder, with no repository', () => {
      const send = () =>
        screen.getByRole<HTMLButtonElement>('button', { name: 'sessions.new.composer.send' });
      fireEvent.click(screen.getByRole('button', { name: 'where' }));
      fireEvent.click(screen.getByRole('button', { name: 'host' }));
      fireEvent.change(taskField(), { target: { value: 'Tidy the notes' } });
      expect(send().disabled).toBe(true);

      fireEvent.click(screen.getByRole('button', { name: 'folder:use' }));
      expect(send().disabled).toBe(false);
    });

    /** A repository picked before the switch stays in the draft, and is not prepared. */
    it('asks the host to prepare nothing', () => {
      prepared.mockClear();
      fireEvent.click(screen.getByRole('button', { name: 'repositories' }));
      fireEvent.click(screen.getByRole('button', { name: 'where' }));
      fireEvent.click(screen.getByRole('button', { name: 'host' }));

      expect(prepared).not.toHaveBeenCalled();
    });

    it('remembers the folder for that host', () => {
      fireEvent.click(screen.getByRole('button', { name: 'where' }));
      fireEvent.click(screen.getByRole('button', { name: 'host' }));
      fireEvent.click(screen.getByRole('button', { name: 'folder:use' }));

      const folders = JSON.parse(accountStorage.getItem('oppenheimer.new-session.folders') ?? '{}');
      expect(folders['host-2']).toEqual({ path: '/home/me/code/atlas', home: '/home/me' });
    });

    /** The blank terminal starts on no task: send is on with the field empty. */
    it('sends the blank terminal with no task, as a folder and no checkouts', async () => {
      created.mockClear();
      fillRequired();
      fireEvent.click(screen.getByRole('button', { name: 'where' }));
      fireEvent.click(screen.getByRole('button', { name: 'host' }));
      fireEvent.click(screen.getByRole('button', { name: 'folder:use' }));
      fireEvent.click(screen.getByRole('button', { name: 'agent:shell' }));

      const send = screen.getByRole<HTMLButtonElement>('button', {
        name: 'sessions.new.composer.send',
      });
      expect(send.disabled).toBe(false);
      await act(async () => fireEvent.click(send));

      expect(created).toHaveBeenCalledTimes(1);
      expect(created.mock.calls[0]?.[0].input).toEqual({
        hostId: 'host-2',
        agent: 'shell',
        folder: '/home/me/code/atlas',
        launch: { model: null },
        projectId: 'project-1',
        name: 'Release blockers',
      });
    });

    /**
     * The walk of every project stops at a thousand: a project the picker
     * found past it is still the workspace's, so the session is filed under
     * it, not under Unassigned.
     */
    it('files the session under a project picked past the walk of every project', async () => {
      act(() =>
        reads.set({
          ...reads.get(),
          stoppedShort: new Error('stopped at a thousand'),
          picked: [{ ...PROJECTS[0], id: 'project-far', name: 'Far away' }],
        }),
      );
      created.mockClear();
      fireEvent.click(screen.getByRole('button', { name: 'project:far' }));
      nameField('Release blockers');
      fireEvent.click(screen.getByRole('button', { name: 'where' }));
      fireEvent.click(screen.getByRole('button', { name: 'host' }));
      fireEvent.click(screen.getByRole('button', { name: 'folder:use' }));
      fireEvent.click(screen.getByRole('button', { name: 'agent:shell' }));
      await act(async () =>
        fireEvent.click(screen.getByRole('button', { name: 'sessions.new.composer.send' })),
      );

      expect(created).toHaveBeenCalledTimes(1);
      expect(created.mock.calls[0]?.[0].input).toMatchObject({ projectId: 'project-far' });
    });

    /**
     * Open terminal on another screen starts a blank terminal through New
     * session (`?start=true`). The name held for the session being written is
     * not that terminal's: it is not sent, and it is still held afterwards.
     */
    it('names nothing it starts on its own, and keeps the name held for the draft', async () => {
      cleanup();
      setNewSessionName('Release blockers');
      search.value = { start: true };
      renderForm();
      created.mockClear();
      fireEvent.click(screen.getByRole('button', { name: 'where' }));
      fireEvent.click(screen.getByRole('button', { name: 'host' }));
      fireEvent.click(screen.getByRole('button', { name: 'folder:use' }));
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'agent:shell' })));

      expect(created).toHaveBeenCalledTimes(1);
      expect(created.mock.calls[0]?.[0].input).not.toHaveProperty('name');
      expect(newSessionName()).toBe('Release blockers');
    });

    describe('without a project or a name', () => {
      const press = () =>
        act(async () =>
          fireEvent.click(screen.getByRole('button', { name: 'sessions.new.composer.send' })),
        );

      beforeEach(() => {
        offerProjects();
        created.mockClear();
        fireEvent.click(screen.getByRole('button', { name: 'where' }));
        fireEvent.click(screen.getByRole('button', { name: 'host' }));
        fireEvent.click(screen.getByRole('button', { name: 'folder:use' }));
        fireEvent.change(taskField(), { target: { value: 'Fix the wallet' } });
      });

      // Breaks if send files the session under Unassigned, or names it itself.
      it('starts nothing, says what is missing until it is filled, then starts', async () => {
        await press();
        expect(created).not.toHaveBeenCalled();
        expect(screen.getByRole('alert').textContent).toBe('sessions.new.missing.both');
        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'project' }));

        fireEvent.click(screen.getByRole('button', { name: 'project' }));
        expect(screen.getByRole('alert').textContent).toBe('sessions.new.missing.name');
        // Spaces are no name.
        nameField('   ');
        await press();
        expect(created).not.toHaveBeenCalled();
        const name = screen.getByRole('textbox', { name: 'sessions.new.name.label' });
        expect(document.activeElement).toBe(name);
        expect(name.getAttribute('aria-invalid')).toBe('true');

        nameField('Wallet');
        expect(screen.queryByRole('alert')).toBeNull();
        await press();
        expect(created.mock.calls[0]?.[0].input).toMatchObject({
          projectId: 'project-1',
          name: 'Wallet',
          prompt: 'Fix the wallet',
        });
      });

      // Breaks if a pick no read has answered for, which may be Unassigned,
      // is sent, or if the message outlives the read that settles it.
      it('waits for a remembered project to be read, then takes it', async () => {
        fireEvent.click(screen.getByRole('button', { name: 'project' }));
        nameField('Wallet');
        const down = new Error('projects unavailable');
        act(() => reads.set({ ...reads.get(), projects: [], picked: [], stoppedShort: down }));
        await press();
        expect(created).not.toHaveBeenCalled();
        expect(screen.getByRole('alert').textContent).toBe('sessions.new.missing.project');

        act(() => reads.set({ ...reads.get(), projects: PROJECTS, stoppedShort: null }));
        expect(screen.queryByRole('alert')).toBeNull();
        await press();
        expect(created.mock.calls[0]?.[0].input).toMatchObject({ projectId: 'project-1' });
      });

      // An earlier visit could remember Unassigned: it is not a pick.
      it('takes a remembered Unassigned as no project', async () => {
        const kept = accountStorage.getItem('oppenheimer.new-session.draft') ?? '{}';
        cleanup();
        accountStorage.setItem(
          'oppenheimer.new-session.draft',
          JSON.stringify({ ...JSON.parse(kept), projectId: 'project-0' }),
        );
        reads.set({
          ...reads.get(),
          projects: [...PROJECTS, { ...PROJECTS[0], id: 'project-0', isUnassigned: true }],
        });
        renderForm();
        nameField('Wallet');
        await press();
        expect(created).not.toHaveBeenCalled();
        expect(screen.getByRole('alert').textContent).toBe('sessions.new.missing.project');
      });
    });

    it('keeps a task rewritten while the start was in flight, which was not sent', async () => {
      created.mockClear();
      fillRequired();
      fireEvent.click(screen.getByRole('button', { name: 'where' }));
      fireEvent.click(screen.getByRole('button', { name: 'host' }));
      fireEvent.click(screen.getByRole('button', { name: 'folder:use' }));
      const textarea = taskField();
      fireEvent.change(textarea, { target: { value: 'Fix the wallet' } });
      await act(async () =>
        fireEvent.click(screen.getByRole('button', { name: 'sessions.new.composer.send' })),
      );
      fireEvent.change(textarea, { target: { value: 'Then the login redirect' } });

      act(() =>
        createOptions.current?.onSuccess?.({ id: 'session-1' }, created.mock.calls[0]?.[0]),
      );
      expect(newSessionTask()).toBe('Then the login redirect');
    });

    it('keeps the half-written task when a blank terminal starts without it', async () => {
      // Open terminal starts a shell with no prompt; the task typed earlier
      // was not sent, so it must still be there.
      setNewSessionTask('Fix the wallet');
      created.mockClear();
      fireEvent.click(screen.getByRole('button', { name: 'where' }));
      fireEvent.click(screen.getByRole('button', { name: 'host' }));
      fireEvent.click(screen.getByRole('button', { name: 'folder:use' }));
      fireEvent.click(screen.getByRole('button', { name: 'agent:shell' }));

      act(() =>
        createOptions.current?.onSuccess?.({ id: 'session-1' }, { input: { prompt: undefined } }),
      );
      expect(newSessionTask()).toBe('Fix the wallet');
    });

    it('forgets the half-written task once a session starts from it, and not before', async () => {
      created.mockClear();
      fillRequired();
      fireEvent.click(screen.getByRole('button', { name: 'where' }));
      fireEvent.click(screen.getByRole('button', { name: 'host' }));
      fireEvent.click(screen.getByRole('button', { name: 'folder:use' }));
      fireEvent.change(taskField(), { target: { value: 'Fix the wallet' } });
      await act(async () =>
        fireEvent.click(screen.getByRole('button', { name: 'sessions.new.composer.send' })),
      );

      expect(created).toHaveBeenCalledTimes(1);
      expect(newSessionTask()).toBe('Fix the wallet');

      act(() =>
        createOptions.current?.onSuccess?.({ id: 'session-1' }, created.mock.calls[0]?.[0]),
      );
      expect(newSessionTask()).toBe('');
      expect(accountStorage.getItem('oppenheimer.new-session.task')).toBeNull();
    });
  });
});

/**
 * A project past the walk of every project is read by its id: the one the
 * chip remembers, and the one the address names. A regression drew a failed
 * read as the chip's placeholder while the draft still filed under that id,
 * and left the address's project silently unpicked, with no way to ask again.
 */
describe('NewSessionForm when a project past the walk cannot be read', () => {
  it('says so for the remembered project and asks again on Retry', () => {
    cleanup();
    accountStorage.setItem(
      'oppenheimer.new-session.draft',
      JSON.stringify({ projectId: 'project-far' }),
    );
    reads.set({
      hosts: [],
      projects: PROJECTS,
      stoppedShort: new Error('stopped at a thousand'),
      picked: [],
    });
    projectRead.failing = 'project-far';
    renderForm();

    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(projectRead.failed.refetch).toHaveBeenCalled();
  });

  it('says so for the project the address names and asks again on Retry', () => {
    cleanup();
    search.value = { project: 'project-named' };
    projectRead.failing = 'project-named';
    renderForm();

    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(projectRead.failed.refetch).toHaveBeenCalled();
  });
});
