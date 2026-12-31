import { AppError } from '@oppenheimer/backend-core';
import type {
  CreateSessionDto,
  HostId,
  OrganizationId,
  ProjectId,
  SessionCheckoutInputDto,
  SessionId,
  UserId,
} from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { repositoryAccessFake } from '../../../../github/__tests__/github-ports.spec-support';
import {
  type HostAccessFake,
  hostAccessFake,
} from '../../../../hosts/__tests__/hosts-ports.spec-support';
import { runnerLinkFake } from '../../../../links/__tests__/runner-link.spec-support';
import type {
  LinkRegistryPort,
  RunnerLink,
} from '../../../../links/application/link-registry.port';
import type { ParkedFilePort, StagedFile } from '../../../../links/application/parked-file.port';
import type { StagedFileReaderPort } from '../../../../links/application/staged-file-reader.port';
import { workspaceLookupFake } from '../../../../organizations/__tests__/organizations-ports.spec-support';
import { projectLookupFake } from '../../../../projects/__tests__/projects-ports.spec-support';
import { ProjectEntity } from '../../../../projects/domain/project.entity';
import { userRepositoryFake } from '../../../../users/__tests__/users-ports.spec-support';
import {
  type WorkSessionRepositoryFake,
  workSessionRepositoryFake,
} from '../../../__tests__/session-repository.spec-support';
import {
  sessionLaunchCredentialsFake,
  sessionNamingResolverFake,
  sessionPlanFactoryFake,
} from '../../../__tests__/sessions-collaborators.spec-support';
import { sessionDispatchFake } from '../../../__tests__/sessions-ports.spec-support';
import { CloudAttachmentsResolver } from '../../../application/cloud/cloud-attachments.resolver';
import type { CloudFilesPort } from '../../../application/cloud/cloud-files.port';
import { CloudTaskFactory } from '../../../application/cloud/cloud-task.factory';
import { SessionAttachmentsResolver } from '../../../application/launch/session-attachments.resolver';
import type { SessionDispatchPort } from '../../../application/launch/session-dispatch.port';
import { SessionLaunchSpecFactory } from '../../../application/launch/session-launch.factory';
import { SessionPlanFactory } from '../../../application/launch/session-plan.factory';
import type { SessionNameProposal } from '../../../application/naming/session-naming.resolver';
import { SessionCheckoutEntity } from '../../../domain/checkouts/session-checkout.entity';
import { WorkSessionEntity } from '../../../domain/work-session.entity';
import { CreateSessionCommand } from '../create-session.command';
import { CreateSessionCommandHandler } from '../create-session.command-handler';

/**
 * The create path's refusals and its one retry, which is the whole of what
 * this handler decides. Everything else — the directory name, the branch, the
 * repository's own name — belongs to the factory and is tested where it lives.
 */

const SCOPE = {
  userId: testId<UserId>('user-1'),
  organizationId: testId<OrganizationId>('org-acme'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

const INPUT = {
  hostId: testId<HostId>('host-1'),
  projectId: testId<ProjectId>('project-1'),
  agent: 'claude-code' as const,
  checkouts: [{ installationId: 'installation-1', githubRepoId: 42 }],
};

function project() {
  return ProjectEntity.createNew({
    organizationId: testId('org-acme'),
    name: 'xrp-mobile',
    slug: 'xrp-mobile',
    repositories: [
      {
        installationId: 'installation-1',
        githubRepoId: '42',
        repositoryFullName: 'acme/xrp-mobile',
        baseBranch: 'main',
        isDefault: true,
      },
    ],
  });
}

function checkoutOf(sessionId: SessionId, input: SessionCheckoutInputDto): SessionCheckoutEntity {
  return SessionCheckoutEntity.createNew({
    organizationId: testId('org-acme'),
    sessionId,
    installationId: 'installation-1',
    githubRepoId: String(input.githubRepoId),
    repositoryFullName: 'acme/xrp-mobile',
    directoryName: 'xrp-mobile',
    baseBranch: 'main',
    branch: 'oppenheimer/swift-wren-7gyezw',
  });
}

function launches(cloudFiles: CloudFilesPort): SessionLaunchSpecFactory {
  return new SessionLaunchSpecFactory(
    workspaceLookupFake({ slugOf: async () => 'jordi' }),
    sessionLaunchCredentialsFake({ for: vi.fn().mockResolvedValue({}) }),
    new CloudTaskFactory(cloudFiles),
    userRepositoryFake({ findOneById: async () => None }),
  );
}

/** Where a cloud session's files are kept: ids in order, a link per launch. */
function cloudStore() {
  let next = 0;
  return {
    keep: vi.fn(async (_owner, files: readonly { mediaType: StagedFile['mediaType'] }[]) =>
      files.map((file) => ({ imageId: `kept-${++next}`, mediaType: file.mediaType })),
    ),
    link: vi.fn(async (_owner, file: { imageId: string }) => `https://api.test/f/${file.imageId}`),
    sampleLink: () => 'https://api.test/api/v1/cloud-files/00000000-0000-0000-0000-000000000000',
    open: vi.fn(),
  } satisfies CloudFilesPort;
}

/** The image store in memory: staged uploads by id, checked against their owner as the adapter does. */
function imageStore(uploads: Record<string, StagedFile> = {}) {
  const staged = new Map(Object.entries(uploads));
  let next = 0;
  const read = (
    ids: readonly string[],
    owner: { organizationId: OrganizationId; userId: UserId },
  ) => {
    const found = ids.map((id) => staged.get(id));
    return found.every(
      (image) => image?.organizationId === owner.organizationId && image.userId === owner.userId,
    )
      ? (found as StagedFile[])
      : undefined;
  };
  return {
    park: vi.fn(),
    stage: vi.fn(),
    claim: vi.fn(async (ids: readonly string[], owner) =>
      read(ids, owner)?.map((image) => ({
        imageId: `parked-${++next}`,
        mediaType: image.mediaType,
      })),
    ),
    readStaged: vi.fn(async (ids: readonly string[], owner) => read(ids, owner)),
    collect: vi.fn(),
  } satisfies ParkedFilePort & StagedFileReaderPort;
}

/** The link registry: the host linked with these capabilities, or not linked at all. */
function linksWith(capabilities: RunnerLink['capabilities'] | null): LinkRegistryPort {
  return {
    register: vi.fn(),
    unregister: vi.fn(),
    nextEpoch: vi.fn(),
    find: vi.fn(() => (capabilities ? runnerLinkFake({ capabilities }) : undefined)),
  };
}

describe('CreateSessionCommandHandler', () => {
  let sessions: WorkSessionRepositoryFake;
  let hosts: HostAccessFake;
  let dispatch: SessionDispatchPort;
  let plan: SessionPlanFactory;
  let naming: ReturnType<typeof sessionNamingResolverFake>;
  let store: ReturnType<typeof imageStore>;
  let cloudFiles: ReturnType<typeof cloudStore>;
  let links: LinkRegistryPort;
  let handler: CreateSessionCommandHandler;

  beforeEach(() => {
    store = imageStore();
    cloudFiles = cloudStore();
    links = linksWith(['session.image', 'session.create.images']);
    sessions = workSessionRepositoryFake({
      findOneByIdempotencyKey: async () => None,
      createIfUnclaimed: async (session) => ({ session, created: true, refused: null }),
    });
    hosts = hostAccessFake({ assertUsable: async () => ({ probedTools: null }) });
    dispatch = sessionDispatchFake({
      create: vi.fn().mockResolvedValue({ delivered: false, hints: [] }),
    });
    plan = sessionPlanFactoryFake({
      resolveProject: vi.fn().mockResolvedValue(project()),
      attachCheckout: async (_scope, session, input) => checkoutOf(session.id, input),
      cwdCheckoutIdFor: vi.fn().mockReturnValue(null),
    });

    naming = sessionNamingResolverFake({
      propose: async () => null,
      record: async () => undefined,
    });

    handler = rebuild();
  });

  /** The handler over the current fakes; a test that swaps the store or the link calls it again. */
  function rebuild() {
    return new CreateSessionCommandHandler(
      sessions,
      hosts,
      dispatch,
      plan,
      launches(cloudFiles),
      naming,
      new SessionAttachmentsResolver(store, links),
      new CloudAttachmentsResolver(store, cloudFiles, new CloudTaskFactory(cloudFiles)),
      links,
    );
  }

  const command = (
    overrides: Partial<ConstructorParameters<typeof CreateSessionCommand>[0]> = {},
  ) =>
    new CreateSessionCommand({
      scope: SCOPE,
      userId: testId('user-1'),
      input: INPUT,
      idempotencyKey: 'key-1',
      origin: 'person',
      ...overrides,
    });

  it('mints a slug, records the request and the cwd, and dispatches the job', async () => {
    const { sessionId, hints } = await handler.execute(command());
    const [session] = vi.mocked(sessions.createIfUnclaimed).mock.calls[0];

    expect(sessionId).toBe(session.id);
    expect(session.slug).toMatch(/^[a-z]+-[a-z]+-[0-9a-z]{6}$/);
    expect(session.state).toBe('starting');
    // Two entries, one transaction, one action: the request and where the agent
    // runs. The second is an event because `cwdCheckoutId` is part of the fold.
    const [, events] = vi.mocked(sessions.createIfUnclaimed).mock.calls[0];
    expect(events.map((event) => event.kind)).toEqual(['session.requested', 'session.cwd_set']);
    expect(events.every((event) => event.source === 'api')).toBe(true);
    expect(dispatch.create).toHaveBeenCalledOnce();
    // An undelivered job is never a second log entry; the response carries only
    // the hints the dispatcher raised, here none.
    expect(hints).toEqual([]);
  });

  it('carries the dispatcher’s hints back on the response', async () => {
    vi.mocked(dispatch.create).mockResolvedValue({ delivered: false, hints: ['host_offline'] });

    await expect(handler.execute(command())).resolves.toMatchObject({ hints: ['host_offline'] });
    // And appends nothing for it: "we could not reach the host just now" is about
    // this request, not about the session's history.
    expect(vi.mocked(sessions.createIfUnclaimed).mock.calls[0][1]).toHaveLength(2);
  });

  it('refuses when the project was archived while it was being planned', async () => {
    // The project row is locked inside the insert transaction, so this is the race
    // decided rather than detected afterwards.
    vi.mocked(sessions.createIfUnclaimed).mockResolvedValue({
      session: WorkSessionEntity.request({
        organizationId: testId('org-acme'),
        projectId: testId('project-1'),
        createdByUserId: testId('user-1'),
        hostId: testId('host-1'),
        slug: 'bold-otter-3f9a7k',
        agent: 'claude-code',
      }),
      created: false,
      refused: 'project-archived',
    });

    await expect(handler.execute(command())).rejects.toMatchObject({ code: 'SESSIONS_006' });
    expect(dispatch.create).not.toHaveBeenCalled();
  });

  it('refuses when the host was unpaired while it was being planned', async () => {
    vi.mocked(sessions.createIfUnclaimed).mockResolvedValue({
      session: WorkSessionEntity.request({
        organizationId: testId('org-acme'),
        projectId: testId('project-1'),
        createdByUserId: testId('user-1'),
        hostId: testId('host-1'),
        slug: 'bold-otter-3f9a7k',
        agent: 'claude-code',
      }),
      created: false,
      refused: 'host-unpaired',
    });

    await expect(handler.execute(command())).rejects.toMatchObject({ code: 'HOSTS_001' });
    expect(dispatch.create).not.toHaveBeenCalled();
  });

  it('returns the session a retry already created, and asks nobody anything', async () => {
    const existing = WorkSessionEntity.request({
      organizationId: testId('org-acme'),
      projectId: testId('project-1'),
      createdByUserId: testId('user-1'),
      hostId: testId('host-1'),
      slug: 'bold-otter-3f9a7k',
      agent: 'claude-code',
      idempotencyKey: 'key-1',
    });
    vi.mocked(sessions.findOneByIdempotencyKey).mockResolvedValue(Some(existing));

    await expect(handler.execute(command())).resolves.toMatchObject({ sessionId: existing.id });
    // The point of the key: no second directory, no second branch, and no second
    // trip to GitHub or to the host.
    expect(hosts.assertUsable).not.toHaveBeenCalled();
    expect(sessions.createIfUnclaimed).not.toHaveBeenCalled();
    expect(dispatch.create).not.toHaveBeenCalled();
  });

  it('does not dispatch again when the insert lost the race', async () => {
    const other = WorkSessionEntity.request({
      organizationId: testId('org-acme'),
      projectId: testId('project-1'),
      createdByUserId: testId('user-1'),
      hostId: testId('host-1'),
      slug: 'quiet-heron-b210c4',
      agent: 'claude-code',
      idempotencyKey: 'key-1',
    });
    vi.mocked(sessions.createIfUnclaimed).mockResolvedValue({
      session: other,
      created: false,
      refused: null,
    });

    await expect(handler.execute(command())).resolves.toMatchObject({ sessionId: other.id });
    expect(dispatch.create).not.toHaveBeenCalled();
  });

  it('refuses a host the caller cannot use, before writing anything', async () => {
    // `hostId` is the one reference in the schema a constraint cannot hold, so this
    // check is the constraint. It has to run before the first insert.
    hosts.assertUsable.mockRejectedValue(
      new AppError({ code: 'HOSTS_001', message: 'Host not found', httpStatus: 404 }),
    );

    await expect(handler.execute(command())).rejects.toMatchObject({ code: 'HOSTS_001' });
    expect(sessions.createIfUnclaimed).not.toHaveBeenCalled();
  });

  it('refuses an agent the host runner was built without, before writing anything', async () => {
    // A runner from before Grok probes no `grok`, and would fail the launch as an
    // unknown agent after the session was recorded.
    hosts.assertUsable.mockResolvedValue({
      probedTools: ['git', 'tmux', 'claude', 'codex', 'opencode'],
    });
    const grok = command({ input: { ...INPUT, agent: 'grok' } });

    await expect(handler.execute(grok)).rejects.toMatchObject({ code: 'SESSIONS_011' });
    expect(sessions.createIfUnclaimed).not.toHaveBeenCalled();
    expect(dispatch.create).not.toHaveBeenCalled();
  });

  describe('a session in a folder on the host', () => {
    const inFolder = () =>
      command({
        input: {
          hostId: testId('host-1'),
          agent: 'claude-code',
          checkouts: [],
          folder: '/home/jordi/notes',
        },
      });

    it('records the folder, attaches no checkout and sets no cwd, then dispatches it', async () => {
      links = linksWith(['session.folder']);
      handler = rebuild();

      await handler.execute(inFolder());

      const [session, events] = vi.mocked(sessions.createIfUnclaimed).mock.calls[0];
      expect(session.place).toBe('folder');
      expect(session.folderPath).toBe('/home/jordi/notes');
      expect(session.checkouts).toEqual([]);
      expect(plan.attachCheckout).not.toHaveBeenCalled();
      // No checkout to work in, so no `session.cwd_set`: the log says where.
      expect(events.map((event) => event.kind)).toEqual(['session.requested']);
      expect(events[0].payload).toMatchObject({ place: 'folder', folder: '/home/jordi/notes' });
      const [, spec] = vi.mocked(dispatch.create).mock.calls[0];
      expect(spec).toEqual({
        organizationSlug: 'jordi',
        workspaceId: 'org-acme',
      });
    });

    it('refuses a host whose live runner cannot start one with SESSIONS_025, before writing anything', async () => {
      links = linksWith(['session.image']);
      handler = rebuild();

      await expect(handler.execute(inFolder())).rejects.toMatchObject({ code: 'SESSIONS_025' });
      expect(sessions.createIfUnclaimed).not.toHaveBeenCalled();
      expect(dispatch.create).not.toHaveBeenCalled();
    });

    it('accepts one for an offline host: its next hello is sent it', async () => {
      links = linksWith(null);
      handler = rebuild();
      vi.mocked(dispatch.create).mockResolvedValue({ delivered: false, hints: ['host_offline'] });

      await expect(handler.execute(inFolder())).resolves.toMatchObject({ hints: ['host_offline'] });
      expect(sessions.createIfUnclaimed).toHaveBeenCalledOnce();
    });
  });

  it('checks out several repositories, one directory each, and starts the agent in the first', async () => {
    // The real factory over a fake GitHub: two repositories sharing a short name
    // must not land in one directory, and the agent starts in the one asked first.
    const found = { name: 'app', private: true, archived: false, pushedAt: null };
    const repositories = {
      acme: { ...found, githubRepoId: 42, fullName: 'acme/app', defaultBranch: 'main' },
      other: { ...found, githubRepoId: 77, fullName: 'other/app', defaultBranch: 'trunk' },
    };
    plan = new SessionPlanFactory(
      repositoryAccessFake({
        repositoryOf: async (_scope, _installation, githubRepoId) =>
          githubRepoId === 42 ? repositories.acme : repositories.other,
      }),
      projectLookupFake({ findOneById: vi.fn().mockResolvedValue(Some(project())) }),
    );
    handler = rebuild();

    await handler.execute(
      command({
        input: {
          ...INPUT,
          checkouts: [
            { installationId: 'installation-1', githubRepoId: 42 },
            { installationId: 'installation-1', githubRepoId: 77 },
          ],
        },
      }),
    );

    const [session, events] = vi.mocked(sessions.createIfUnclaimed).mock.calls[0];
    expect(session.checkouts.map((checkout) => checkout.directoryName)).toEqual([
      'app',
      'other--app',
    ]);
    expect(session.checkouts.map((checkout) => checkout.baseBranch)).toEqual(['main', 'trunk']);
    expect(new Set(session.checkouts.map((checkout) => checkout.branch)).size).toBe(1);
    expect(events.find((event) => event.kind === 'session.cwd_set')?.payload).toEqual({
      checkoutId: session.checkouts[0].id,
    });
    expect(dispatch.create).toHaveBeenCalledOnce();
  });

  it('sends a worktree session with its branch and the ids its work folder is named by', async () => {
    await handler.execute(command());

    const [, spec] = vi.mocked(dispatch.create).mock.calls[0];
    expect(spec).toMatchObject({
      organizationSlug: 'jordi',
      workspaceId: 'org-acme',
      branch: expect.stringMatching(/^oppenheimer\//),
    });
  });

  describe('attached images', () => {
    const upload = (userId = 'user-1'): StagedFile => ({
      organizationId: testId('org-acme'),
      userId: testId(userId),
      mediaType: 'image/png',
      data: Buffer.from('png'),
    });
    const attached = (ids: string[]) =>
      command({ input: { ...INPUT, prompt: 'look at this', attachmentIds: ids } });

    it('parks the uploads for this session before the row, and records their ids', async () => {
      store = imageStore({ 'a-1': upload(), 'a-2': upload() });
      // The resolver reads `store` when called, so rebuild the handler around it.
      handler = rebuild();

      await handler.execute(attached(['a-1', 'a-2']));

      const [session, events] = vi.mocked(sessions.createIfUnclaimed).mock.calls[0];
      expect(store.claim).toHaveBeenCalledWith(
        ['a-1', 'a-2'],
        { organizationId: 'org-acme', userId: 'user-1' },
        { hostId: 'host-1', sessionId: session.id },
      );
      const images = [
        { imageId: 'parked-1', mediaType: 'image/png' },
        { imageId: 'parked-2', mediaType: 'image/png' },
      ];
      // The log keeps the ids, so a create sent again after a reconnect names them.
      expect(events.find((event) => event.kind === 'prompt.first')?.payload).toEqual({
        text: 'look at this',
        images,
      });
      const [, spec] = vi.mocked(dispatch.create).mock.calls[0];
      expect(spec.images).toEqual(images);
    });

    it('refuses an upload that is not the caller’s, before writing anything', async () => {
      store = imageStore({ 'a-1': upload('someone-else') });
      handler = rebuild();

      await expect(handler.execute(attached(['a-1']))).rejects.toMatchObject({
        code: 'SESSIONS_019',
      });
      expect(sessions.createIfUnclaimed).not.toHaveBeenCalled();
    });

    it('refuses a host that cannot take them now, before parking or writing anything', async () => {
      store = imageStore({ 'a-1': upload() });
      links = linksWith(null);
      handler = rebuild();
      await expect(handler.execute(attached(['a-1']))).rejects.toMatchObject({
        code: 'SESSIONS_016',
      });

      links = linksWith(['session.image']);
      handler = rebuild();
      await expect(handler.execute(attached(['a-1']))).rejects.toMatchObject({
        code: 'SESSIONS_017',
      });
      expect(store.claim).not.toHaveBeenCalled();
      expect(sessions.createIfUnclaimed).not.toHaveBeenCalled();
    });

    it('refuses a PDF for a runner that takes images only, before writing anything', async () => {
      store = imageStore({
        'a-1': upload(),
        'a-2': { ...upload(), mediaType: 'application/pdf', data: Buffer.from('%PDF-1.7') },
      });
      handler = rebuild();
      await expect(handler.execute(attached(['a-1', 'a-2']))).rejects.toMatchObject({
        code: 'SESSIONS_017',
      });
      expect(sessions.createIfUnclaimed).not.toHaveBeenCalled();

      links = linksWith(['session.image', 'session.create.images', 'session.files']);
      handler = rebuild();
      await handler.execute(attached(['a-1', 'a-2']));
      const [, spec] = vi.mocked(dispatch.create).mock.calls[0];
      expect(spec.images?.map((image) => image.mediaType)).toEqual([
        'image/png',
        'application/pdf',
      ]);
    });

    describe('for a cloud session', () => {
      const cloud = (ids: string[], prompt = 'look at this') =>
        command({ input: { ...INPUT, cloud: true, prompt, attachmentIds: ids } });

      // A runner that starts cloud sessions and takes no file at all: the
      // cloud's agent downloads them, not the host.
      beforeEach(() => {
        links = linksWith(['session.cloud']);
      });

      it('keeps them under the session and links each in the task, asking no runner capability', async () => {
        store = imageStore({
          'a-1': upload(),
          'a-2': { ...upload(), mediaType: 'application/pdf', data: Buffer.from('%PDF-1.7') },
        });
        handler = rebuild();

        await handler.execute(cloud(['a-1', 'a-2']));

        const [session, events] = vi.mocked(sessions.createIfUnclaimed).mock.calls[0];
        expect(store.claim).not.toHaveBeenCalled();
        expect(cloudFiles.keep).toHaveBeenCalledWith(
          { organizationId: 'org-acme', sessionId: session.id },
          [
            expect.objectContaining({ mediaType: 'image/png' }),
            expect.objectContaining({ mediaType: 'application/pdf' }),
          ],
        );
        // The log names the kept files, so a create sent again links them afresh.
        expect(events.find((event) => event.kind === 'prompt.first')?.payload).toEqual({
          text: 'look at this',
          images: [
            { imageId: 'kept-1', mediaType: 'image/png' },
            { imageId: 'kept-2', mediaType: 'application/pdf' },
          ],
        });
        const [, spec] = vi.mocked(dispatch.create).mock.calls[0];
        expect(spec.images).toBeUndefined();
        expect(spec.prompt).toMatch(/^look at this\n/);
        expect(spec.prompt).toContain("-o /tmp/attachments/1.png 'https://api.test/f/kept-1'");
        expect(spec.prompt).toContain("-o /tmp/attachments/2.pdf 'https://api.test/f/kept-2'");
      });

      it('refuses a task its links would take past 2 KB with SESSIONS_040, keeping and writing nothing', async () => {
        store = imageStore({ 'a-1': upload() });
        handler = rebuild();

        await expect(handler.execute(cloud(['a-1'], 'x'.repeat(1_900)))).rejects.toMatchObject({
          code: 'SESSIONS_040',
        });
        expect(cloudFiles.keep).not.toHaveBeenCalled();
        expect(sessions.createIfUnclaimed).not.toHaveBeenCalled();
      });

      it('refuses an upload that is not the caller’s with SESSIONS_019, keeping nothing', async () => {
        store = imageStore({ 'a-1': upload('someone-else') });
        handler = rebuild();

        await expect(handler.execute(cloud(['a-1']))).rejects.toMatchObject({
          code: 'SESSIONS_019',
        });
        expect(cloudFiles.keep).not.toHaveBeenCalled();
        expect(sessions.createIfUnclaimed).not.toHaveBeenCalled();
      });
    });

    it('asks nothing of the host when nothing is attached', async () => {
      links = linksWith(null);
      handler = rebuild();

      await handler.execute(command());

      expect(store.claim).not.toHaveBeenCalled();
      expect(vi.mocked(dispatch.create).mock.calls[0][1].images).toBeUndefined();
    });
  });

  it('refuses when the project the repository belongs to is archived', async () => {
    vi.mocked(plan.resolveProject).mockRejectedValue(
      new AppError({ code: 'PROJECTS_004', message: 'That project is archived', httpStatus: 409 }),
    );

    await expect(handler.execute(command())).rejects.toMatchObject({ code: 'PROJECTS_004' });
    expect(sessions.createIfUnclaimed).not.toHaveBeenCalled();
  });

  it('refuses a caller with no active workspace', async () => {
    await expect(
      handler.execute(command({ scope: { ...SCOPE, organizationId: null } })),
    ).rejects.toMatchObject({ code: 'SESSIONS_002' });
  });

  /**
   * The composer's foot row and its first task, which is what the create request
   * grew for the New session screen.
   *
   * The launch assertions are about the same rule from different sides: the launch
   * is *stated in the log*, because the columns that carry it are a projection of
   * that log and writing them any other way would be a second truth.
   */
  describe('the launch and the first task', () => {
    const run = (input: Partial<CreateSessionDto>) =>
      handler.execute(command({ input: { ...INPUT, ...input }, idempotencyKey: null }));

    function requestPayload() {
      const [, events] = vi.mocked(sessions.createIfUnclaimed).mock.calls[0];
      const requested = events.find((event) => event.kind === 'session.requested');
      return requested?.payload as { launch?: Record<string, unknown> };
    }

    // What the handler owes is the *statement* in the log; the columns follow from
    // it when the repository folds the batch, which is asserted against the fold
    // itself in `__tests__/session-state.spec.ts` rather than through a mock that
    // would only prove the mock records what it was handed.
    it('states the launch in the log, where the columns are folded from', async () => {
      await run({ launch: { model: 'claude-opus-5-5', permission: 'auto', effort: 'high' } });

      expect(requestPayload().launch).toEqual({
        model: 'claude-opus-5-5',
        permission: 'auto',
        effort: 'high',
        environment: null,
        teleport: null,
        remoteProject: null,
      });
    });

    // An Antigravity cloud session opens in the Remote Agents project named
    // after the session's project, kept on the launch so a restart and a
    // renamed project still open the one it began in. A host session, and
    // another agent's cloud, name none.
    it('names the session project as the Remote Agents project of an Antigravity cloud session', async () => {
      links = linksWith(['session.cloud.antigravity', 'session.cloud']);
      handler = rebuild();
      await run({ agent: 'antigravity', cloud: true, prompt: 'fix the list' });
      expect(requestPayload().launch?.remoteProject).toBe('xrp-mobile');

      vi.mocked(sessions.createIfUnclaimed).mockClear();
      await run({ agent: 'antigravity' });
      expect(requestPayload().launch?.remoteProject).toBeNull();

      vi.mocked(sessions.createIfUnclaimed).mockClear();
      await run({ agent: 'claude-code', cloud: true, prompt: 'fix the list' });
      expect(requestPayload().launch?.remoteProject).toBeNull();
    });

    // A conversation in Google's cloud runs in the CLI's default mode and asks
    // as the account's remote agent settings say, which no flag sets: a level
    // recorded for it would show a safeguard that is not there. The same agent
    // on a host keeps the level asked for.
    it('records no permission level for an Antigravity cloud session', async () => {
      links = linksWith(['session.cloud.antigravity', 'session.cloud']);
      handler = rebuild();
      await run({
        agent: 'antigravity',
        cloud: true,
        prompt: 'fix the list',
        launch: { permission: 'auto' },
      });
      expect(requestPayload().launch?.permission).toBeNull();

      vi.mocked(sessions.createIfUnclaimed).mockClear();
      await run({ agent: 'antigravity', launch: { permission: 'auto' } });
      expect(requestPayload().launch?.permission).toBe('auto');
    });

    // The levels are the model's: the runner drops one the model lacks, so the
    // record does not name a level nothing ran at.
    it('records no effort the model does not offer', async () => {
      await run({ launch: { model: 'claude-haiku-4-5', effort: 'high' } });
      expect(requestPayload().launch?.effort).toBeNull();

      vi.mocked(sessions.createIfUnclaimed).mockClear();
      await run({ launch: { model: 'claude-opus-5-5', effort: 'ultra' } });
      expect(requestPayload().launch?.effort).toBeNull();
    });

    it('defaults to the level that asks, never to one that escalates', async () => {
      await run({});

      expect(requestPayload().launch).toEqual({
        model: null,
        permission: 'ask',
        effort: null,
        environment: null,
        teleport: null,
        remoteProject: null,
      });
    });

    it('records the first task as prompt.first and sends it with the launch', async () => {
      await run({ prompt: 'Fix the wallet list empty state' });

      const [, events] = vi.mocked(sessions.createIfUnclaimed).mock.calls[0];
      const prompt = events.find((event) => event.kind === 'prompt.first');
      expect(prompt?.source).toBe('api');
      expect(prompt?.payload).toEqual({ text: 'Fix the wallet list empty state' });

      // It rides the launch rather than a second message, so the host gives it to
      // the agent once the agent is up rather than racing it.
      const [, spec] = vi.mocked(dispatch.create).mock.calls[0];
      expect(spec.prompt).toBe('Fix the wallet list empty state');
    });

    it('names the session from that task, keyed on the entry that carried it', async () => {
      const proposal = { name: 'Wallet list empty state', source: 'model' as const };
      naming.propose.mockResolvedValue(proposal);

      await run({ prompt: 'Fix the wallet list empty state' });

      const [, events] = vi.mocked(sessions.createIfUnclaimed).mock.calls[0];
      const prompt = events.find((event) => event.kind === 'prompt.first');
      expect(naming.propose).toHaveBeenCalledWith(
        expect.anything(),
        'Fix the wallet list empty state',
      );
      expect(naming.record).toHaveBeenCalledWith(
        expect.anything(),
        proposal,
        prompt?.idempotencyKey,
      );
    });

    it('asks for the name while the host is told, and answers once it has one', async () => {
      // The model's round trip overlaps the dispatch rather than following it, and
      // the create waits for the proposal — which the resolver bounds by its
      // deadline — so the response carries the name.
      let answer: (value: SessionNameProposal) => void = () => {};
      naming.propose.mockReturnValue(
        new Promise<SessionNameProposal>((resolve) => {
          answer = resolve;
        }),
      );

      const pending = run({ prompt: 'Fix the wallet list empty state' });
      await vi.waitFor(() => expect(dispatch.create).toHaveBeenCalled());
      expect(naming.record).not.toHaveBeenCalled();

      answer({ name: 'Fix the wallet list empty state', source: 'prompt' });
      await pending;
      expect(naming.record).toHaveBeenCalledTimes(1);
    });

    it('writes no prompt entry and names nothing when the composer was empty', async () => {
      await run({});

      const [, events] = vi.mocked(sessions.createIfUnclaimed).mock.calls[0];
      expect(events.some((event) => event.kind === 'prompt.first')).toBe(false);
      expect(naming.propose).not.toHaveBeenCalled();
    });
  });
});
