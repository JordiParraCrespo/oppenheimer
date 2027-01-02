import { Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryCacheFake } from '../../../../../../__tests__/cache-fake.spec-support';
import { testId } from '../../../../../../__tests__/ids.spec-support';
import {
  type WorkSessionRepositoryFake,
  workSessionRepositoryFake,
} from '../../../../../__tests__/session-repository.spec-support';
import { SessionLoaderResolver } from '../../../../../application/session-loader.resolver';
import { AttachTicketFactory } from '../../../../../application/terminal/attach-ticket.factory';
import { WorkSessionEntity } from '../../../../../domain/work-session.entity';
import {
  type SessionShareRepositoryFake,
  sessionShareRepositoryFake,
} from '../../../__tests__/sharing-ports.spec-support';
import { SessionShareAccessResolver } from '../../../application/session-share-access.resolver';
import { SessionShareEntity } from '../../../domain/session-share.entity';
import { IssueSharedAttachTicketCommand } from '../issue-shared-attach-ticket.command';
import { IssueSharedAttachTicketCommandHandler } from '../issue-shared-attach-ticket.command-handler';

/**
 * A guest's ticket is judged as the person who shared the session, and
 * carries the share and the guest, so the relay can re-check both and keep a
 * `read` share from typing. A share that opens nothing mints nothing.
 */

const GUEST = {
  userId: testId<UserId>('u-guest'),
  email: 'guest@example.com',
  emailVerified: true,
};

function session(organizationId = 'org-1') {
  return WorkSessionEntity.request({
    organizationId: testId(organizationId),
    projectId: testId('project-1'),
    createdByUserId: testId('u-owner'),
    hostId: testId('host-1'),
    slug: 'bold-otter-3f9a7k',
    agent: 'claude-code',
  });
}

describe('IssueSharedAttachTicketCommandHandler', () => {
  let work: WorkSessionEntity;
  let share: SessionShareEntity;
  let shares: SessionShareRepositoryFake;
  let sessions: WorkSessionRepositoryFake;
  let cache: ReturnType<typeof memoryCacheFake>;
  let handler: IssueSharedAttachTicketCommandHandler;

  let clock: FakeClock;

  beforeEach(() => {
    clock = new FakeClock(Time.now());
    work = session();
    share = SessionShareEntity.share({
      now: new Date(),
      organizationId: testId('org-1'),
      sessionId: work.id,
      sharedByUserId: testId('u-owner'),
      settings: { audience: 'link', access: 'read', lifetime: '24h' },
    });
    shares = sessionShareRepositoryFake({ findOneBySlug: async () => Some(share) });
    sessions = workSessionRepositoryFake({ findOneByIdForMachine: async () => Some(work) });
    cache = memoryCacheFake();
    handler = new IssueSharedAttachTicketCommandHandler(
      new SessionShareAccessResolver(shares, new SessionLoaderResolver(sessions), clock),
      new AttachTicketFactory(cache),
    );
  });

  const command = (
    viewer: IssueSharedAttachTicketCommand['viewer'] = GUEST,
    resourceScope: IssueSharedAttachTicketCommand['resourceScope'] = undefined,
  ) => new IssueSharedAttachTicketCommand({ slug: share.slug, viewer, resourceScope });

  it('mints a ticket judged as the sharer, naming the share, its access and the guest', async () => {
    await handler.execute(command());

    expect(cache.setIfAbsent).toHaveBeenCalledWith(
      expect.stringMatching(/^attach:/),
      {
        sessionId: work.id,
        organizationId: 'org-1',
        window: 0,
        userId: 'u-owner',
        share: { shareId: share.id, readOnly: true, viewerUserId: 'u-guest' },
      },
      60,
    );
  });

  it('asks a signed-out caller to sign in before reading the share', async () => {
    await expect(handler.execute(command(null))).rejects.toMatchObject({ code: 'SESSIONS_022' });
    expect(shares.findOneBySlug).not.toHaveBeenCalled();
    expect(cache.setIfAbsent).not.toHaveBeenCalled();
  });

  it('mints nothing for an address that is not shared', async () => {
    shares.findOneBySlug.mockResolvedValue(None);
    await expect(handler.execute(command())).rejects.toMatchObject({ code: 'SESSIONS_021' });
    expect(cache.setIfAbsent).not.toHaveBeenCalled();
  });

  it('mints nothing once the share ran out, though its row is still there', async () => {
    clock.advance(Duration.hours(24).plus(Duration.seconds(1)));
    await expect(handler.execute(command())).rejects.toMatchObject({ code: 'SESSIONS_021' });
    expect(sessions.findOneByIdForMachine).not.toHaveBeenCalled();
    expect(cache.setIfAbsent).not.toHaveBeenCalled();
  });

  it('mints nothing for someone a people share does not name', async () => {
    share = SessionShareEntity.share({
      now: new Date(),
      organizationId: testId('org-1'),
      sessionId: work.id,
      sharedByUserId: testId('u-owner'),
      settings: {
        audience: 'people',
        access: 'write',
        people: ['ada@example.com'],
        lifetime: '1h',
      },
    });
    await expect(handler.execute(command())).rejects.toMatchObject({ code: 'SESSIONS_023' });
    expect(cache.setIfAbsent).not.toHaveBeenCalled();
  });

  // Breaks if a token kept to one organization types into a session of another
  // because its owner was invited there.
  it('mints nothing for a credential pinned to another organization, and mints inside its own', async () => {
    const pinnedTo = (id: string) => ({ organizationIds: [testId<OrganizationId>(id)] });
    await expect(handler.execute(command(GUEST, pinnedTo('org-2')))).rejects.toMatchObject({
      code: 'SESSIONS_021',
    });
    expect(cache.setIfAbsent).not.toHaveBeenCalled();
    await handler.execute(command(GUEST, pinnedTo('org-1')));
    expect(cache.setIfAbsent).toHaveBeenCalledOnce();
  });

  it('mints nothing once the session is closed', async () => {
    vi.spyOn(work, 'isResolved', 'get').mockReturnValue(true);
    await expect(handler.execute(command())).rejects.toMatchObject({ code: 'SESSIONS_021' });
  });

  it('mints nothing for a share whose row names another workspace’s session', async () => {
    sessions.findOneByIdForMachine.mockResolvedValue(Some(session('org-2')));
    await expect(handler.execute(command())).rejects.toMatchObject({ code: 'SESSIONS_021' });
  });
});
