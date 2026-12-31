import { Logger } from '@nestjs/common';
import { CLOUD_REPLY_PREAMBLE, type HostId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import type { HostClaudeAccountsPort } from '../../../../hosts/application/claude-accounts/host-claude-accounts.port';
import { workSessionRepositoryFake } from '../../../__tests__/session-repository.spec-support';
import { sessionCloudChatRepositoryFake } from '../../../__tests__/sessions-ports.spec-support';
import type {
  CloudSessionReplyOutcome,
  CloudSessionReplyPort,
} from '../../../application/cloud/cloud-session-reply.port';
import type {
  CloudChatReply,
  SessionCloudChatRepositoryPort,
} from '../../../database/session-cloud-chat.repository.port';
import { SESSION_EVENT_KINDS } from '../../../domain/session-state.policy';
import { WorkSessionEntity } from '../../../domain/work-session.entity';
import { WakeCloudSessionCommand } from '../wake-cloud-session.command';
import { WakeCloudSessionCommandHandler } from '../wake-cloud-session.command-handler';

/**
 * A reply the Stop hook did not take is sent from a host on the session's
 * claude.ai account, so it wakes the session: claimed first, so it never goes
 * twice; handed back to the hook when it certainly did not go; kept when it
 * may have. The claim itself, and its race with the hook, is
 * `session-cloud-chat.integration.spec.ts`.
 */

const CLOUD_ID = 'session_014a8EH8DJs95X1iK8ZH9Y82';

function cloudSession(overrides: Partial<Parameters<typeof WorkSessionEntity.request>[0]> = {}) {
  const session = WorkSessionEntity.request({
    organizationId: testId('org-acme'),
    projectId: testId('project-1'),
    createdByUserId: testId('user-1'),
    hostId: testId('host-1'),
    slug: 'bold-otter-3f9a7k',
    agent: 'claude-code',
    place: 'cloud',
    ...overrides,
  });
  session.recordEvents([
    {
      seq: 1,
      kind: SESSION_EVENT_KINDS.STARTED,
      payload: { agentSessionId: CLOUD_ID, checkouts: [] },
      occurredAt: new Date(),
    },
  ]);
  return session;
}

const reply: CloudChatReply = {
  id: 'reply-1',
  authorId: 'user-1',
  text: 'Now tag the release',
  createdAt: new Date(),
  collectedAt: new Date(),
  deliveredVia: 'host',
};

function harness(
  found: WorkSessionEntity | null,
  {
    hosts = ['host-1', 'host-2'],
    claimed = reply as CloudChatReply | null,
    deferredUntil = null as Date | null,
    outcome = { kind: 'sent', hostId: 'host-1' } as CloudSessionReplyOutcome,
  } = {},
) {
  const sessions = workSessionRepositoryFake({
    findOneByIdForMachine: async () => (found ? Some(found) : None),
  });
  const chat = {
    claimReplyForHost: vi.fn().mockResolvedValue(claimed),
    releaseHostClaim: vi.fn().mockResolvedValue(undefined),
    deferWakeWhileLeased: vi.fn().mockResolvedValue(deferredUntil),
  } satisfies Pick<
    SessionCloudChatRepositoryPort,
    'claimReplyForHost' | 'releaseHostClaim' | 'deferWakeWhileLeased'
  >;
  const accounts = {
    signedInLike: vi.fn().mockResolvedValue(hosts),
  } satisfies HostClaudeAccountsPort;
  const replies = { send: vi.fn().mockResolvedValue(outcome) } satisfies CloudSessionReplyPort;
  const handler = new WakeCloudSessionCommandHandler(
    sessions,
    sessionCloudChatRepositoryFake(chat),
    accounts,
    replies,
  );
  const run = () =>
    handler.execute(
      new WakeCloudSessionCommand({ wake: { sessionId: testId('s-1'), replyId: 'reply-1' } }),
    );
  return { run, chat, accounts, replies };
}

describe('waking a cloud session with a reply', () => {
  it('sends the reply as the hook would, from the hosts on the launching host’s account', async () => {
    const { run, accounts, replies, chat } = harness(cloudSession());
    await expect(run()).resolves.toBe('sent');
    expect(accounts.signedInLike).toHaveBeenCalledWith('host-1', 'user-1');
    expect(replies.send).toHaveBeenCalledWith(
      ['host-1', 'host-2'],
      CLOUD_ID,
      `${CLOUD_REPLY_PREAMBLE}\n\nNow tag the release`,
    );
    expect(chat.releaseHostClaim).not.toHaveBeenCalled();
  });

  it('sends nothing for a reply the hook already took', async () => {
    const { run, replies } = harness(cloudSession(), { claimed: null });
    await expect(run()).resolves.toBe('taken');
    expect(replies.send).not.toHaveBeenCalled();
  });

  it('comes back when the browser extension’s unconfirmed claim lapses, sending nothing now', async () => {
    const { run, replies, chat } = harness(cloudSession(), {
      claimed: null,
      deferredUntil: new Date('2026-11-28T01:00:01Z'),
    });
    // Breaks if a reply the extension holds but never posts is left to no one:
    // the wake that found it held must be staged again for the lease's end.
    await expect(run()).resolves.toBe('deferred');
    expect(chat.deferWakeWhileLeased).toHaveBeenCalledWith('s-1', 'reply-1');
    expect(replies.send).not.toHaveBeenCalled();
  });

  it('claims nothing when no host is on the session’s account', async () => {
    const { run, chat, replies } = harness(cloudSession(), { hosts: [] });
    await expect(run()).resolves.toBe('no_account');
    expect(chat.claimReplyForHost).not.toHaveBeenCalled();
    expect(replies.send).not.toHaveBeenCalled();
  });

  it.each([
    { kind: 'no_host' } as const,
    {
      kind: 'refused',
      hostId: testId<HostId>('host-1'),
      code: 'SESS_020',
      detail: 'Session not found',
    } as const,
  ])('hands the reply back to the hook when it certainly did not go ($kind)', async (outcome) => {
    const { run, chat } = harness(cloudSession(), { outcome });
    await expect(run()).resolves.toBe(outcome.kind);
    expect(chat.releaseHostClaim).toHaveBeenCalledWith('s-1', 'reply-1');
  });

  it('keeps the claim on a send that may have gone, so the hook never delivers it again', async () => {
    const { run, chat } = harness(cloudSession(), {
      outcome: { kind: 'unconfirmed', hostId: testId('host-1'), code: 'SESS_021' },
    });
    await expect(run()).resolves.toBe('unconfirmed');
    expect(chat.releaseHostClaim).not.toHaveBeenCalled();
  });

  it('does nothing for a session that is gone or keeps no cloud chat', async () => {
    for (const found of [null, cloudSession({ agent: 'codex' })]) {
      const { run, chat, replies } = harness(found);
      await expect(run()).resolves.toBe('no_session');
      expect(chat.claimReplyForHost).not.toHaveBeenCalled();
      expect(replies.send).not.toHaveBeenCalled();
    }
  });

  it('warns once with the runner’s code when a host refuses, never what its CLI printed', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { run } = harness(cloudSession(), {
      outcome: {
        kind: 'refused',
        hostId: testId('host-1'),
        code: 'SESS_020',
        detail: `could not send "${reply.text}"`,
      },
    });

    await run();

    expect(warn.mock.calls).toStrictEqual([
      [
        {
          message: 'A host could not send a cloud reply; it waits for its hook',
          sessionId: 's-1',
          replyId: 'reply-1',
          hostId: 'host-1',
          code: 'SESS_020',
        },
      ],
    ]);
    warn.mockRestore();
  });
});
