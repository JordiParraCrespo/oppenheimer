import { AppError } from '@oppenheimer/backend-core';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { Some } from 'oxide.ts';
import { beforeEach, describe, expect, it } from 'vitest';
import { memoryCacheFake } from '../../../../__tests__/cache-fake.spec-support';
import { testId } from '../../../../__tests__/ids.spec-support';
import {
  type HostAccessFake,
  hostAccessFake,
} from '../../../../hosts/__tests__/hosts-ports.spec-support';
import { HostErrors } from '../../../../hosts/domain/hosts.errors';
import { workSessionRepositoryFake } from '../../../__tests__/session-repository.spec-support';
import { SessionLoaderResolver } from '../../../application/session-loader.resolver';
import { AttachTicketFactory } from '../../../application/terminal/attach-ticket.factory';
import { WorkSessionEntity } from '../../../domain/work-session.entity';
import { IssueAttachTicketCommand } from '../issue-attach-ticket.command';
import { IssueAttachTicketCommandHandler } from '../issue-attach-ticket.command-handler';

/**
 * A ticket buys a PTY on somebody's machine, so owning the session is not
 * enough: the caller must still be able to use its host. A grant revoked, or a
 * host unpaired, since the session was created is a 404 and no ticket.
 */

const SCOPE = {
  userId: testId<UserId>('user-1'),
  organizationId: testId<OrganizationId>('org-acme'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

function session() {
  return WorkSessionEntity.request({
    organizationId: testId('org-acme'),
    projectId: testId('project-1'),
    createdByUserId: testId('user-1'),
    hostId: testId('host-1'),
    slug: 'bold-otter-3f9a7k',
    agent: 'claude-code',
  });
}

describe('IssueAttachTicketCommandHandler', () => {
  let hosts: HostAccessFake;
  let cache: ReturnType<typeof memoryCacheFake>;
  let handler: IssueAttachTicketCommandHandler;
  let work: WorkSessionEntity;

  beforeEach(() => {
    work = session();
    const sessions = workSessionRepositoryFake({ findOneById: async () => Some(work) });
    hosts = hostAccessFake({ assertUsable: async () => ({ probedTools: null }) });
    cache = memoryCacheFake();
    handler = new IssueAttachTicketCommandHandler(
      new SessionLoaderResolver(sessions),
      hosts,
      new AttachTicketFactory(cache),
    );
  });

  const command = () =>
    new IssueAttachTicketCommand({
      scope: SCOPE,
      sessionId: work.id,
      userId: testId('user-1'),
      window: 0,
      device: false,
    });

  it('mints a ticket for a session on a host the caller can still use', async () => {
    const issued = await handler.execute(command());

    expect(hosts.assertUsable).toHaveBeenCalledWith(SCOPE, 'host-1');
    expect(cache.setIfAbsent).toHaveBeenCalledOnce();
    expect(issued.ticket).toEqual(expect.any(String));
  });

  it('refuses with HOSTS_001, and mints nothing, once the host is out of reach', async () => {
    hosts.assertUsable.mockRejectedValue(new AppError(HostErrors.NOT_FOUND));

    // Regression: the ticket used to be minted, and redeemed, after the grant
    // that let the caller use the host was revoked.
    await expect(handler.execute(command())).rejects.toMatchObject({ code: 'HOSTS_001' });
    expect(cache.setIfAbsent).not.toHaveBeenCalled();
  });
});
