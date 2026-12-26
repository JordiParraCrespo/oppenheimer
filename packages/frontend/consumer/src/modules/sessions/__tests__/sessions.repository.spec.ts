import {
  heyApiSdk,
  type PaginatedSessionsResponseDto,
  type SessionEventResponseDto,
  type SessionPageMetaDto,
  type SessionResponseDto,
} from '@oppenheimer/api-client';
import { AppError, type SdkResult } from '@oppenheimer/frontend-core/kernel';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ok } from '../../../__tests__/sdk-answers';
import {
  SessionsRepository,
  toCreateSessionRequest,
  toStartCloudSessionRequest,
} from '../sessions.repository';

/** A question as the runner asks it, before anything fills in what it left out. */
interface SparseQuestion {
  kind: 'question';
  id: string;
  questions: {
    question: string;
    multiSelect: boolean;
    options: { label: string; description?: string }[];
  }[];
}
type SessionsPage = Omit<PaginatedSessionsResponseDto, 'data'> & {
  data: (Omit<SessionResponseDto, 'decision'> & {
    decision: SessionResponseDto['decision'] | SparseQuestion;
  })[];
};
type FindSessions = (
  ...args: Parameters<typeof heyApiSdk.findSessions>
) => Promise<SdkResult<SessionsPage>>;

// Typed as the repository reads an answer, where the body, or a question's
// header, may be missing: the generated signature promises both.
const findSessions = vi.hoisted(() => vi.fn<FindSessions>());

vi.mock('@oppenheimer/api-client', () => ({
  heyApiSdk: {
    findSessions,
    findSessionEvents: vi.fn(),
    closeSession: vi.fn(),
    answerSessionDecision: vi.fn(),
    openSessionWindow: vi.fn(),
  },
}));

function session(id: string): SessionResponseDto {
  return {
    id,
    organizationId: 'org-1',
    projectId: 'project-1',
    hostId: 'host-1',
    name: id,
    slug: 'bold-otter-a1b2c3',
    agent: 'claude-code',
    launch: { model: null, permission: 'ask', effort: null, remoteProject: null },
    state: 'working',
    lifecycle: 'open',
    cwdCheckoutId: null,
    agentSessionId: null,
    lastEventAt: null,
    stoppedAt: null,
    place: 'worktree',
    folderPath: null,
    checkouts: [],
    stateSeq: 1,
    cloud: null,
    hidden: false,
    botId: null,
    parentSessionId: null,
    unreadReport: null,
    lastReport: null,
    lastActivityAt: null,
    muted: false,
    unattended: null,
    decision: null,
    agentReport: null,
    notice: null,
    hints: [],
    createdAt: '2026-09-28T10:00:00.000Z',
    updatedAt: '2026-09-28T10:00:00.000Z',
  };
}

const page = (ids: string[], nextCursor: string | null, extra: Partial<SessionPageMetaDto> = {}) =>
  ok({ data: ids.map(session), meta: { limit: 100, nextCursor, ...extra } });

describe('SessionsRepository.findAll', () => {
  let repository: SessionsRepository;

  beforeEach(() => {
    vi.clearAllMocks();
    repository = new SessionsRepository();
  });

  it('follows nextCursor until it is null, and never asks for a page number', async () => {
    findSessions
      .mockResolvedValueOnce(page(['s1', 's2'], 'c1', { total: 5, page: 1, totalPages: 3 }))
      .mockResolvedValueOnce(page(['s3', 's4'], 'c2'))
      .mockResolvedValueOnce(page(['s5'], null));

    const sessions = await repository.findAll();

    expect(sessions.map((each) => each.id)).toEqual(['s1', 's2', 's3', 's4', 's5']);
    expect(findSessions.mock.calls.map(([options]) => options?.query)).toEqual([
      { limit: 100, resolved: 'false' },
      { limit: 100, resolved: 'false', cursor: 'c1' },
      { limit: 100, resolved: 'false', cursor: 'c2' },
    ]);
  });

  it('stops after one request when the first page is the last', async () => {
    findSessions.mockResolvedValueOnce(page([], null));
    await expect(repository.findAll()).resolves.toEqual([]);
    expect(heyApiSdk.findSessions).toHaveBeenCalledTimes(1);
  });

  it('treats an absent body as a failed read, not an empty list', async () => {
    findSessions.mockResolvedValue({ response: new Response() });

    const error = await repository.findAll().catch((e) => e as AppError);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('SESSIONS_CLIENT_001');
  });
});

/**
 * The API takes a close for a host that is offline and keeps it owed, sending
 * it again when the host reconnects. Refusing it here was right while nothing
 * re-sent it; now it would tell the reader a delete failed that is on its way.
 */
describe('SessionsRepository.close', () => {
  beforeEach(() => vi.clearAllMocks());

  it('answers a close that has not reached its host yet with the close owed', async () => {
    vi.mocked(heyApiSdk.closeSession).mockResolvedValue(
      ok({
        ...session('s1'),
        hints: ['host_offline'],
        closeRequest: { requestedAt: '2026-10-18T12:00:00Z', acceptUnpushedWork: false },
      }),
    );

    const closed = await new SessionsRepository().close('s1');

    expect(closed.isHostOffline).toBe(true);
    expect(closed.isClosing).toBe(true);
  });

  it('answers the row of a close its host was sent', async () => {
    vi.mocked(heyApiSdk.closeSession).mockResolvedValue(ok(session('s1')));
    await expect(new SessionsRepository().close('s1')).resolves.toMatchObject({ id: 's1' });
  });
});

/**
 * The open's body is what decides between a shell and a second agent: `shell`
 * is the plain shell, which the API takes as no agent at all (it refuses
 * `shell` as one), any other agent is sent by its catalog id with the launch
 * choices made for it, and a shell never carries a model, an effort or a
 * permission level.
 */
describe('SessionsRepository.openWindow', () => {
  beforeEach(() => vi.clearAllMocks());

  const opened = ok({
    window: { index: 1, name: 'codex', agent: false },
    windows: [
      { index: 0, name: 'claude', agent: true },
      { index: 1, name: 'codex', agent: false },
    ],
  });
  const sentBodies = () =>
    vi.mocked(heyApiSdk.openSessionWindow).mock.calls.map(([options]) => options?.body);

  it('sends the agent it names with the launch and first task chosen for it, and answers with its window', async () => {
    vi.mocked(heyApiSdk.openSessionWindow).mockResolvedValue(opened);

    const result = await new SessionsRepository().openWindow('s1', {
      agent: 'codex',
      model: 'gpt-6.1-terra',
      effort: 'high',
      permission: 'full',
      prompt: 'Fix the picker',
    });
    await new SessionsRepository().openWindow('s1', { agent: 'codex', prompt: '   ' });

    expect(sentBodies()).toEqual([
      {
        agent: 'codex',
        model: 'gpt-6.1-terra',
        effort: 'high',
        permission: 'full',
        prompt: 'Fix the picker',
      },
      { agent: 'codex' },
    ]);
    expect(result.window).toMatchObject({ index: 1, name: 'codex' });
  });

  it('sends nothing for a plain shell, named or not, whatever launch came with it', async () => {
    vi.mocked(heyApiSdk.openSessionWindow).mockResolvedValue(opened);

    await new SessionsRepository().openWindow('s1', {
      agent: 'shell',
      model: 'm',
      permission: 'full',
      prompt: 'ls',
    });
    await new SessionsRepository().openWindow('s1', { effort: 'high' });
    await new SessionsRepository().openWindow('s1');

    expect(sentBodies()).toEqual([{}, {}, {}]);
  });
});

describe('SessionsRepository.findStartLog', () => {
  const entry = (
    seq: number,
    kind: string,
    payload: Record<string, unknown> = {},
  ): SessionEventResponseDto => ({
    id: `e-${seq}`,
    sessionId: 's1',
    seq,
    source: 'runner',
    kind,
    payload,
    occurredAt: '2026-09-28T10:00:00.000Z',
    recordedAt: '2026-09-28T10:00:00.000Z',
  });
  const stepEntry = (seq: number, step: string, status: string) =>
    entry(seq, 'session.step', { step, status });

  beforeEach(() => vi.clearAllMocks());

  it('reads past session.started, which is the pane, and stops at the agent step', async () => {
    vi.mocked(heyApiSdk.findSessionEvents)
      .mockResolvedValueOnce(
        ok({
          data: [
            stepEntry(1, 'host', 'done'),
            entry(2, 'session.started'),
            stepEntry(3, 'clone', 'done'),
          ],
          nextSeq: 3,
        }),
      )
      .mockResolvedValueOnce(
        ok({
          data: [stepEntry(4, 'worktree', 'done'), stepEntry(5, 'agent', 'done')],
          nextSeq: 6,
        }),
      );

    const entries = await new SessionsRepository().findStartLog('s1');

    expect(entries.map((entry) => entry.seq)).toEqual([1, 2, 3, 4, 5]);
    // The agent step settled it: no third page is asked for.
    expect(heyApiSdk.findSessionEvents).toHaveBeenCalledTimes(2);
  });
});

/**
 * A session runs in its checkouts or in a folder, never both: the API refuses a
 * body that carries the two, so a folder create must not grow an empty
 * `checkouts`.
 */
describe('toCreateSessionRequest', () => {
  it('sends a folder session with its folder and no checkouts', () => {
    expect(
      toCreateSessionRequest({ hostId: 'host-1', agent: 'shell', folder: '/home/jordi' }),
    ).toEqual({ hostId: 'host-1', agent: 'shell', folder: '/home/jordi' });
  });

  it('sends a worktree session with its checkouts and no folder', () => {
    const body = toCreateSessionRequest({
      hostId: 'host-1',
      agent: 'claude-code',
      checkouts: [{ installationId: 'inst-1', githubRepoId: 42 }],
      prompt: 'Fix it',
    });

    expect(body).toEqual({
      hostId: 'host-1',
      agent: 'claude-code',
      checkouts: [{ installationId: 'inst-1', githubRepoId: 42 }],
      prompt: 'Fix it',
    });
    expect(body).not.toHaveProperty('folder');
  });
});

/**
 * A session's pending decision reaches the console as the API states it, with
 * what the runner left out read as null, and an answer goes to the decision
 * route as the body the API takes.
 */
/** A vendor's cloud session carries the name the person typed, as a host session does. */
describe('toStartCloudSessionRequest', () => {
  const start = {
    provider: 'cursor' as const,
    checkout: { installationId: 'i-1', githubRepoId: 42, baseBranch: 'main' },
    prompt: 'Fix it',
  };

  it('sends the name the person typed', () => {
    expect(toStartCloudSessionRequest({ ...start, name: 'Release blockers' })).toMatchObject({
      name: 'Release blockers',
    });
  });

  it('sends no name when none was typed, so the conversation names it', () => {
    expect(toStartCloudSessionRequest(start)).not.toHaveProperty('name');
  });
});

describe('SessionsRepository decisions', () => {
  let repository: SessionsRepository;

  beforeEach(() => {
    vi.clearAllMocks();
    repository = new SessionsRepository();
  });

  it('reads a question with its absent header and descriptions as null', async () => {
    findSessions.mockResolvedValueOnce(
      ok({
        data: [
          {
            ...session('s1'),
            decision: {
              kind: 'question',
              id: 'toolu_1',
              questions: [
                {
                  question: 'Which screens?',
                  multiSelect: true,
                  options: [{ label: 'Wallet' }, { label: 'All', description: 'Every tab' }],
                },
              ],
            },
          },
          session('s2'),
        ],
        meta: { limit: 100, nextCursor: null },
      }),
    );

    const [asked, quiet] = await repository.findAll();

    expect(asked?.decision).toEqual({
      kind: 'question',
      id: 'toolu_1',
      questions: [
        {
          header: null,
          question: 'Which screens?',
          multiSelect: true,
          options: [
            { label: 'Wallet', description: null },
            { label: 'All', description: 'Every tab' },
          ],
        },
      ],
    });
    expect(quiet?.decision).toBeNull();
  });

  it('answers a permission by its option and returns the session the API answers', async () => {
    vi.mocked(heyApiSdk.answerSessionDecision).mockResolvedValueOnce(ok(session('s1')));

    const answered = await repository.answerDecision('s1', { id: 'perm-a', option: 0 });

    expect(answered.id).toBe('s1');
    expect(heyApiSdk.answerSessionDecision).toHaveBeenCalledWith({
      path: { id: 's1' },
      body: { id: 'perm-a', option: 0 },
    });
  });
});
