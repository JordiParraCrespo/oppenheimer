import { describe, expect, it } from 'vitest';
import { hasPlace, toCreateInput, toStartCloudInput } from '../launch-input';
import type { SessionDraft } from '../session-draft';

/**
 * What New session posts for each place: a folder and no checkouts, or a
 * checkout per repository and no folder — never both, and nothing while the
 * draft names no place.
 */
const draft: SessionDraft = {
  where: 'worktree',
  cloudProvider: null,
  cloudModel: null,
  projectId: null,
  hostId: 'host-1',
  scope: [{ id: 'installation-1:42', branch: 'main' }],
  folder: '/home/jordi/notes',
  agent: 'claude-code',
  model: null,
  permission: 'auto',
  efforts: {},
  codexEnvironment: null,
};

const extras = { prompt: 'Fix it', attachmentIds: [] };

/**
 * A name typed beside the project is the person's, sent trimmed; an empty or
 * blank one is not sent, so the session is named from its conversation.
 */
describe('the session name', () => {
  it('sends a typed name, trimmed, on a host session and a vendor’s cloud session', () => {
    expect(toCreateInput(draft, { ...extras, name: '  Checkout on Safari ' })).toMatchObject({
      name: 'Checkout on Safari',
    });
    expect(
      toStartCloudInput({ ...draft, cloudProvider: 'cursor' }, 'Fix it', 'Checkout on Safari'),
    ).toMatchObject({ name: 'Checkout on Safari' });
  });

  it('sends no name when none was typed, so the conversation names the session', () => {
    expect(toCreateInput(draft, { ...extras, name: '   ' })).not.toHaveProperty('name');
    expect(toStartCloudInput({ ...draft, cloudProvider: 'cursor' }, 'Fix it')).not.toHaveProperty(
      'name',
    );
  });
});

describe('toCreateInput', () => {
  // Codex's cloud runs the task in the environment picked on this host, or
  // in Codex's default environment when none was.
  it('sends a Codex cloud session with the environment picked on its host', () => {
    const codex: SessionDraft = {
      ...draft,
      where: 'cloud',
      agent: 'codex',
      codexEnvironment: { hostId: 'host-1', id: 'e_6845a1b2c3d4', label: 'Oppenheimer web' },
    };

    expect(toCreateInput(codex, extras)).toMatchObject({
      cloud: true,
      agent: 'codex',
      codexEnvironment: 'e_6845a1b2c3d4',
    });
    // Another host is signed in to its own ChatGPT account, which may not have it.
    expect(toCreateInput({ ...codex, hostId: 'host-2' }, extras)).not.toHaveProperty(
      'codexEnvironment',
    );
    expect(toCreateInput({ ...codex, where: 'worktree' }, extras)).not.toHaveProperty(
      'codexEnvironment',
    );
  });

  it('sends a worktree session with its checkout and no folder', () => {
    const input = toCreateInput(draft, extras);

    expect(input).toMatchObject({
      hostId: 'host-1',
      checkouts: [{ installationId: 'installation-1', githubRepoId: 42, baseBranch: 'main' }],
      prompt: 'Fix it',
    });
    expect(input).not.toHaveProperty('folder');
  });

  it('sends a checkout for every picked repository, each on its own base', () => {
    const input = toCreateInput(
      {
        ...draft,
        scope: [
          { id: 'installation-1:42', branch: 'main' },
          { id: 'installation-1:7', branch: 'develop' },
        ],
      },
      extras,
    );

    expect(input?.checkouts).toEqual([
      { installationId: 'installation-1', githubRepoId: 42, baseBranch: 'main' },
      { installationId: 'installation-1', githubRepoId: 7, baseBranch: 'develop' },
    ]);
  });

  it('sends a folder session with its folder and project, and no checkouts', () => {
    const input = toCreateInput({ ...draft, where: 'folder', projectId: 'project-1' }, extras);

    expect(input).toEqual({
      hostId: 'host-1',
      agent: 'claude-code',
      projectId: 'project-1',
      folder: '/home/jordi/notes',
      launch: { model: null, permission: 'auto' },
      prompt: 'Fix it',
    });
  });

  it('sends a cloud session as Claude Code with its checkout, task and files', () => {
    const input = toCreateInput(
      { ...draft, where: 'cloud', agent: 'claude-code' },
      { prompt: 'Fix it', attachmentIds: ['file-1'] },
    );

    expect(input).toMatchObject({
      hostId: 'host-1',
      agent: 'claude-code',
      cloud: true,
      checkouts: [{ installationId: 'installation-1', githubRepoId: 42, baseBranch: 'main' }],
      prompt: 'Fix it',
      attachmentIds: ['file-1'],
    });
    expect(input).not.toHaveProperty('folder');
  });

  // Naming it twice is refused by the API, and the session never starts.
  it('names a file attached twice once, and keeps the others in order', () => {
    const input = toCreateInput(draft, {
      prompt: 'Fix it',
      attachmentIds: ['file-2', 'file-1', 'file-2'],
    });

    expect(input?.attachmentIds).toEqual(['file-2', 'file-1']);
  });

  // Google's cloud asks as the account's Remote Agents settings say: a level
  // sent for it would be recorded as a safeguard that is not there. The same
  // agent on the host keeps the level picked.
  it('sends an Antigravity cloud session with no permission, and a host one with it', () => {
    const cloud = toCreateInput(
      { ...draft, where: 'cloud', agent: 'antigravity', model: null, permission: 'auto' },
      { prompt: 'Fix it', attachmentIds: [] },
    );
    expect(cloud).toMatchObject({ agent: 'antigravity', cloud: true });
    expect(cloud?.launch).not.toHaveProperty('permission');

    const host = toCreateInput(
      { ...draft, agent: 'antigravity', model: null, permission: 'auto' },
      { prompt: 'Fix it', attachmentIds: [] },
    );
    expect(host?.launch).toMatchObject({ permission: 'auto' });
  });

  it('sends no cloud session without a task: the cloud starts from one', () => {
    expect(
      toCreateInput({ ...draft, where: 'cloud' }, { prompt: '', attachmentIds: [] }),
    ).toBeNull();
  });

  it('sends the blank terminal with no task and no permission', () => {
    expect(
      toCreateInput(
        { ...draft, where: 'folder', agent: 'shell' },
        { prompt: '', attachmentIds: [] },
      ),
    ).toEqual({
      hostId: 'host-1',
      agent: 'shell',
      folder: '/home/jordi/notes',
      launch: { model: null },
    });
  });

  it('sends nothing without a host or a place', () => {
    expect(toCreateInput({ ...draft, hostId: null }, extras)).toBeNull();
    expect(toCreateInput({ ...draft, where: 'folder', folder: null }, extras)).toBeNull();
    expect(toCreateInput({ ...draft, scope: [] }, extras)).toBeNull();
  });
});

describe('hasPlace', () => {
  it('asks a folder session for its folder and a worktree session for a repository', () => {
    expect(hasPlace({ where: 'folder', scope: [], folder: '/srv' })).toBe(true);
    expect(hasPlace({ where: 'folder', scope: draft.scope, folder: null })).toBe(false);
    expect(hasPlace({ where: 'worktree', scope: [], folder: '/srv' })).toBe(false);
  });
});

/**
 * A cloud session is the vendor's agent on one repository with a task: no
 * host, folder or launch level goes with it, and it is never sent as a host
 * session.
 */
describe('toStartCloudInput', () => {
  const cloud = {
    ...draft,
    where: 'cloud' as const,
    cloudProvider: 'cursor' as const,
    cloudModel: 'grok-4.7',
  };

  it('sends the vendor, the repository, the task and the model, and no host', () => {
    expect(toStartCloudInput({ ...cloud, projectId: 'project-1' }, 'Fix it')).toEqual({
      provider: 'cursor',
      projectId: 'project-1',
      checkout: { installationId: 'installation-1', githubRepoId: 42, baseBranch: 'main' },
      prompt: 'Fix it',
      model: 'grok-4.7',
    });
    expect(toCreateInput(cloud, extras)).toBeNull();
  });

  it('leaves the model to the vendor when its own default is picked', () => {
    expect(toStartCloudInput({ ...cloud, cloudModel: null }, 'Fix it')).not.toHaveProperty('model');
  });

  it('sends nothing without a task or a repository, or from a host', () => {
    expect(toStartCloudInput(cloud, '  ')).toBeNull();
    expect(toStartCloudInput({ ...cloud, scope: [] }, 'Fix it')).toBeNull();
    expect(toStartCloudInput(draft, 'Fix it')).toBeNull();
    // Claude Code's cloud is a place the host starts: it is a host session's create.
    const claudeCloud: SessionDraft = { ...draft, where: 'cloud' };
    expect(toStartCloudInput(claudeCloud, 'Fix it')).toBeNull();
    expect(toCreateInput(claudeCloud, extras)).toMatchObject({ cloud: true });
  });

  /**
   * A host's cloud runs the agent the draft holds: Codex picked there is a
   * Codex cloud task, which a regression that pinned Claude Code would start
   * with `claude --cloud` instead. Any other agent falls back to Claude Code.
   */
  it('sends a host’s cloud with Codex when Codex is picked, and Claude Code for any other agent', () => {
    const cloud: SessionDraft = { ...draft, where: 'cloud' };
    expect(toCreateInput({ ...cloud, agent: 'codex' }, extras)).toMatchObject({
      agent: 'codex',
      cloud: true,
    });
    expect(toCreateInput({ ...cloud, agent: 'grok' }, extras)).toMatchObject({
      agent: 'claude-code',
      cloud: true,
    });
  });
});
