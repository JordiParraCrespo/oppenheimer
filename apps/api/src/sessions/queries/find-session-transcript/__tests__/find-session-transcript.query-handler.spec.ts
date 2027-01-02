import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { workSessionRepositoryFake } from '../../../__tests__/session-repository.spec-support';
import { SessionLoaderResolver } from '../../../application/session-loader.resolver';
import type {
  HostTranscriptPage,
  SessionTranscriptOutcome,
  SessionTranscriptPort,
} from '../../../application/transcript/session-transcript.port';
import { SessionCloudRunEntity } from '../../../domain/cloud/session-cloud-run.entity';
import { SESSION_EVENT_KINDS } from '../../../domain/session-state.policy';
import { WorkSessionEntity } from '../../../domain/work-session.entity';
import { FindSessionTranscriptQuery } from '../find-session-transcript.query';
import { FindSessionTranscriptQueryHandler } from '../find-session-transcript.query-handler';

/**
 * A reader's page of a session's conversation: the
 * session is read in the caller's scope before anything is asked of a host,
 * a cloud session's host is never asked (its conversation is at the vendor),
 * what comes back has its secrets taken out, its cursor continues where the
 * host said, and every way of not reading says so instead of an empty page.
 * The wire is the relay adapter's spec; the runner's half is
 * `apps/runner/internal/daemon/link_transcript_test.go`.
 */

const SCOPE = {
  userId: testId<UserId>('user-1'),
  organizationId: testId<OrganizationId>('org-acme'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

function hostSession(): WorkSessionEntity {
  return WorkSessionEntity.request({
    organizationId: testId('org-acme'),
    projectId: testId('project-1'),
    createdByUserId: testId('user-1'),
    hostId: testId('host-1'),
    slug: 'bold-otter-3f9a7k',
    agent: 'claude-code',
  });
}

function line(blocks: unknown[], extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    type: 'assistant',
    uuid: 'u-1',
    timestamp: '2026-11-05T10:00:00.000Z',
    message: { role: 'assistant', content: blocks },
    ...extra,
  });
}

function page(over: Partial<HostTranscriptPage> = {}): HostTranscriptPage {
  return {
    conversation: 'c4b1e09a7f2d3e65',
    entries: [line([{ type: 'text', text: 'Tests pass.' }])],
    from: 0,
    next: 120,
    atEnd: true,
    ...over,
  };
}

describe('FindSessionTranscriptQueryHandler', () => {
  let outcome: SessionTranscriptOutcome;
  let transcripts: { read: ReturnType<typeof vi.fn<SessionTranscriptPort['read']>> };
  let found: WorkSessionEntity | null;
  let handler: FindSessionTranscriptQueryHandler;

  beforeEach(() => {
    found = hostSession();
    outcome = { kind: 'page', page: page() };
    const sessions = workSessionRepositoryFake({
      findOneById: async () => (found ? Some(found) : None),
    });
    transcripts = { read: vi.fn<SessionTranscriptPort['read']>(async () => outcome) };
    handler = new FindSessionTranscriptQueryHandler(
      new SessionLoaderResolver(sessions),
      transcripts,
    );
  });

  const read = (props: { cursor?: string; limit?: number; from?: 'latest' | 'start' } = {}) =>
    handler.execute(
      new FindSessionTranscriptQuery({
        scope: SCOPE,
        sessionId: found?.id ?? testId('00000000-0000-4000-8000-000000000000'),
        limit: props.limit ?? 50,
        cursor: props.cursor,
        from: props.from,
      }),
    );

  // The regression: a session outside the caller's scope (another workspace's)
  // answered, or merely asked of its host, because the id was guessed.
  it('answers a session outside the caller’s scope as not found and asks no host', async () => {
    found = null;
    await expect(read()).rejects.toMatchObject({ code: 'SESSIONS_001' });
    expect(transcripts.read).not.toHaveBeenCalled();
  });

  it("reads the latest turns from the session's own host and hands back a cursor that continues them", async () => {
    const first = await read({ limit: 20 });
    expect(transcripts.read).toHaveBeenCalledWith('host-1', found?.id, { limit: 20 });
    expect(first).toMatchObject({
      status: 'complete',
      reason: null,
      atEnd: true,
      entries: [
        {
          id: 'u-1',
          role: 'assistant',
          at: '2026-11-05T10:00:00.000Z',
          parts: [{ kind: 'text', text: 'Tests pass.', truncated: false }],
        },
      ],
    });

    await read({ cursor: first.nextCursor ?? undefined, limit: 20 });
    expect(transcripts.read).toHaveBeenLastCalledWith('host-1', found?.id, {
      limit: 20,
      conversation: 'c4b1e09a7f2d3e65',
      after: 120,
    });
  });

  // The regression: a reader could only ever start at the latest turns, so a
  // long conversation's beginning was out of reach, and a tail page did not
  // say there was anything before it.
  it('says a page of the latest turns has earlier ones, and asks the host for the first line on from=start', async () => {
    outcome = { kind: 'page', page: page({ from: 4_096, next: 8_192 }) };
    await expect(read()).resolves.toMatchObject({ hasEarlier: true, restarted: false });

    outcome = { kind: 'page', page: page({ from: 0, next: 120, atEnd: false }) };
    const first = await read({ from: 'start', limit: 30 });
    expect(transcripts.read).toHaveBeenLastCalledWith('host-1', found?.id, {
      limit: 30,
      from: 'start',
    });
    expect(first).toMatchObject({ hasEarlier: false, restarted: false, atEnd: false });

    // On from its cursor, a conversation that really was replaced says so.
    outcome = { kind: 'page', page: page({ from: 0, next: 60, restarted: true }) };
    await expect(read({ cursor: first.nextCursor ?? undefined })).resolves.toMatchObject({
      restarted: true,
    });
    expect(transcripts.read).toHaveBeenLastCalledWith('host-1', found?.id, {
      limit: 50,
      conversation: 'c4b1e09a7f2d3e65',
      after: 120,
    });
  });

  // A secret a tool printed must not reach a bot's model provider or a script.
  it('replaces secrets in every part before the page leaves, and counts them', async () => {
    const toolResult = JSON.stringify({
      type: 'user',
      message: {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            content: `GITHUB_TOKEN=ghp_${'a'.repeat(36)}\nOPENAI_API_KEY=sk-proj-${'b'.repeat(40)}`,
          },
        ],
      },
    });
    outcome = {
      kind: 'page',
      page: page({
        entries: [
          line([{ type: 'tool_use', name: 'Bash', input: { command: 'env' } }]),
          toolResult,
        ],
      }),
    };
    const result = await read();
    const text = JSON.stringify(result.entries);
    expect(text).not.toContain('ghp_');
    expect(text).not.toContain('sk-proj-');
    expect(result.redactions).toBeGreaterThanOrEqual(2);
    expect(result.entries[0]?.parts[0]).toMatchObject({ kind: 'tool_call', tool: 'Bash' });
  });

  // The regression: a tool's input is serialized before redaction, so a
  // secret inside a string the agent wrote (a JSON config through Write)
  // reaches the reader with its quotes escaped, past every name scanner.
  it('replaces secrets inside a tool’s serialized input, escaped quotes and all', async () => {
    outcome = {
      kind: 'page',
      page: page({
        entries: [
          line([
            {
              type: 'tool_use',
              name: 'Write',
              input: {
                file_path: 'config.json',
                content: JSON.stringify({
                  password: 'hunter2hunter2',
                  db: { api_key: 'abcd1234efgh' },
                }),
              },
            },
          ]),
        ],
      }),
    };
    const result = await read();
    const text = result.entries[0]?.parts[0]?.text ?? '';
    expect(text).not.toContain('hunter2hunter2');
    expect(text).not.toContain('abcd1234efgh');
    expect(text).toContain('config.json');
    expect(result.redactions).toBe(2);
  });

  it('calls a page partial when the host cut a part or left entries out', async () => {
    outcome = {
      kind: 'page',
      page: page({ entries: [line([{ type: 'text', text: 'long…', truncated: true }])] }),
    };
    await expect(read()).resolves.toMatchObject({ status: 'partial' });
    outcome = { kind: 'page', page: page({ dropped: 2 }) };
    await expect(read()).resolves.toMatchObject({ status: 'partial', dropped: 2 });
  });

  it('leaves out lines that are not messages instead of failing the page', async () => {
    outcome = {
      kind: 'page',
      page: page({
        entries: ['not json', '{"type":"status"}', line([{ type: 'text', text: 'ok' }])],
      }),
    };
    const result = await read();
    expect(result.entries).toHaveLength(1);
  });

  // The regression: a cloud session's host asked about a conversation it never
  // had, or an empty page passed off as a complete one.
  it.each([
    [
      'a Claude Code cloud session its host started',
      () => {
        const session = WorkSessionEntity.request({
          organizationId: testId('org-acme'),
          projectId: testId('project-1'),
          createdByUserId: testId('user-1'),
          hostId: testId('host-1'),
          slug: 'calm-heron-1a2b3c',
          agent: 'claude-code',
          place: 'cloud',
        });
        session.recordEvents([
          {
            seq: 2,
            kind: SESSION_EVENT_KINDS.STARTED,
            payload: { agentSessionId: 'session_01Abc' },
            occurredAt: new Date(),
          },
        ]);
        return session;
      },
      'https://claude.ai/code/session_01Abc',
    ],
    [
      'a Cursor session launched at its vendor',
      () =>
        WorkSessionEntity.requestCloud({
          id: testId('7f0d9e2c-6a4b-4e9a-9c3d-7b1e5a2f8c40'),
          organizationId: testId('org-acme'),
          projectId: testId('project-1'),
          createdByUserId: testId('user-1'),
          slug: 'calm-heron-1a2b3c',
          agent: 'cursor',
          cloudRun: SessionCloudRunEntity.launched(
            {
              organizationId: testId('org-acme'),
              sessionId: testId('7f0d9e2c-6a4b-4e9a-9c3d-7b1e5a2f8c40'),
              provider: 'cursor',
              externalId: 'bc-7f0d',
              url: 'https://cursor.com/agents/bc-7f0d',
              repositoryUrl: 'https://github.com/acme/web',
              run: {
                runId: 'run-1',
                status: 'running',
                branch: null,
                pullRequestUrl: null,
                summary: null,
              },
            },
            new Date(),
          ),
        }),
      'https://cursor.com/agents/bc-7f0d',
    ],
  ])(
    'answers %s as unsupported, with where to read it, and asks no host',
    async (_name, make, vendorUrl) => {
      found = make();
      const result = await read();
      expect(result).toMatchObject({
        status: 'unsupported',
        reason: 'cloud_vendor',
        vendorUrl,
        entries: [],
        nextCursor: null,
      });
      expect(transcripts.read).not.toHaveBeenCalled();
    },
  );

  it.each([
    [{ kind: 'host_offline' } as const, 'unavailable', 'host_offline'],
    [{ kind: 'timed_out' } as const, 'unavailable', 'timed_out'],
    [{ kind: 'not_supported' } as const, 'unsupported', 'runner_too_old'],
    [{ kind: 'failed', code: 'SESS_018' } as const, 'unsupported', 'agent_keeps_none'],
    [{ kind: 'failed', code: 'SESS_001' } as const, 'unavailable', 'host_refused'],
  ])('says why nothing was read when the host answers %o', async (answer, status, reason) => {
    outcome = answer;
    await expect(read()).resolves.toMatchObject({ status, reason, entries: [], nextCursor: null });
  });

  it('refuses a cursor this API did not mint with SESSIONS_049 and asks no host', async () => {
    await expect(read({ cursor: 'made-up' })).rejects.toMatchObject({ code: 'SESSIONS_049' });
    expect(transcripts.read).not.toHaveBeenCalled();
  });
  /**
   * A long reply as a runner that sends it whole puts it on the wire: in
   * pieces across entries of the same line, each after the first starting with
   * the byte of the text it starts at (`agents/claude/page.go`).
   */
  function pieces(text: string, at: number[], uuid = 'u-1'): string[] {
    const bytes = Buffer.from(text, 'utf8');
    const cuts = [0, ...at, bytes.length];
    return cuts.slice(0, -1).map((start, i) =>
      line(
        [
          {
            type: 'text',
            text: bytes.subarray(start, cuts[i + 1]).toString('utf8'),
            ...(i < cuts.length - 2 ? { truncated: true } : {}),
            ...(start > 0 ? { continues: start } : {}),
          },
        ],
        { uuid },
      ),
    );
  }

  // The regression: a reply over the chat view's cut reached a reader cut
  // there, or (sent in pieces) as several parts, a secret split across two of
  // them passing the redaction.
  it('joins a reply the host sent in pieces into one part, redacted whole', async () => {
    const secret = `sk-ant-${'A'.repeat(40)}`;
    const text = `Résumé 🧪 ${'ñandú 日本語 '.repeat(500)}key ${secret} ${'fin ✓ '.repeat(300)}`;
    const inSecret = Buffer.byteLength(text.slice(0, text.indexOf(secret) + 12), 'utf8');
    outcome = { kind: 'page', page: page({ entries: pieces(text, [4_000, inSecret]) }) };

    const answer = await read();

    expect(answer.entries).toHaveLength(1);
    expect(answer.entries[0]?.parts).toEqual([
      expect.objectContaining({
        kind: 'text',
        truncated: false,
        text: text.replace(secret, '[redacted]'),
      }),
    ]);
    expect(answer).toMatchObject({ status: 'complete', redactions: 1 });
  });

  // A piece the page left out (past its bounds) leaves a gap: the piece after
  // it is a part of its own, cut, never joined on as if it followed.
  it('keeps a piece after a gap apart, and says the text is cut', async () => {
    const text = 'a'.repeat(3_000);
    const [head, , tail] = pieces(text, [1_000, 2_000]);
    outcome = {
      kind: 'page',
      page: page({ entries: [head as string, tail as string], dropped: 1 }),
    };

    const answer = await read();

    expect(
      answer.entries.map((entry) => entry.parts.map((part) => [part.text?.length, part.truncated])),
    ).toEqual([[[1_000, true]], [[1_000, true]]]);
    expect(answer.status).toBe('partial');
  });

  it('hands back a cursor that reads the page again from its first entry', async () => {
    outcome = { kind: 'page', page: page({ from: 640, next: 900 }) };
    const first = await read();
    await read({ cursor: first.startCursor ?? undefined });
    expect(transcripts.read).toHaveBeenLastCalledWith('host-1', found?.id, {
      limit: 50,
      conversation: 'c4b1e09a7f2d3e65',
      after: 640,
    });
  });
});
