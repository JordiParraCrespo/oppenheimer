import { ConfigService } from '@nestjs/config';
import { AppError } from '@oppenheimer/backend-core';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { Some } from 'oxide.ts';
import { beforeEach, describe, expect, it } from 'vitest';
import { memoryCacheFake } from '../../../../../../__tests__/cache-fake.spec-support';
import { testId } from '../../../../../../__tests__/ids.spec-support';
import {
  type HostAccessFake,
  hostAccessFake,
} from '../../../../../../hosts/__tests__/hosts-ports.spec-support';
import { HostErrors } from '../../../../../../hosts/domain/hosts.errors';
import {
  type WorkSessionRepositoryFake,
  workSessionRepositoryFake,
} from '../../../../../__tests__/session-repository.spec-support';
import { SessionLoaderResolver } from '../../../../../application/session-loader.resolver';
import { AttachTicketFactory } from '../../../../../application/terminal/attach-ticket.factory';
import { WorkSessionEntity } from '../../../../../domain/work-session.entity';
import { previewAddressOf } from '../../../domain/session-preview.policy';
import { IssueSessionPreviewCommand } from '../issue-session-preview.command';
import { IssueSessionPreviewCommandHandler } from '../issue-session-preview.command-handler';

/**
 * A preview is a session's running app, so it is minted on the attach rule:
 * the session live, its host still the caller's to use. The ticket names the
 * port and travels to that port's own origin; a deployment with no preview
 * domain mints nothing.
 */

const SCOPE = {
  userId: testId<UserId>('user-1'),
  organizationId: testId<OrganizationId>('org-acme'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};
const BASE = 'https://preview.example.test';

describe('IssueSessionPreviewCommandHandler', () => {
  let hosts: HostAccessFake;
  let cache: ReturnType<typeof memoryCacheFake>;
  let sessions: WorkSessionRepositoryFake;
  let work: WorkSessionEntity;

  beforeEach(() => {
    work = WorkSessionEntity.request({
      organizationId: testId('org-acme'),
      projectId: testId('project-1'),
      createdByUserId: testId('user-1'),
      hostId: testId('host-1'),
      slug: 'bold-otter-3f9a7k',
      agent: 'claude-code',
    });
    sessions = workSessionRepositoryFake({ findOneById: async () => Some(work) });
    hosts = hostAccessFake({ assertUsable: async () => ({ probedTools: null }) });
    cache = memoryCacheFake();
  });

  const handlerOn = (previewBaseUrl: string | undefined) =>
    new IssueSessionPreviewCommandHandler(
      new SessionLoaderResolver(sessions),
      hosts,
      new AttachTicketFactory(cache),
      new ConfigService({ 'relay.previewBaseUrl': previewBaseUrl }),
    );

  const command = () =>
    new IssueSessionPreviewCommand({
      scope: SCOPE,
      sessionId: work.id,
      userId: testId('user-1'),
      port: 5173,
      path: '/docs',
      embed: true,
    });

  it("opens on the port's own origin with a ticket that names the port", async () => {
    const issued = await handlerOn(BASE).execute(command());

    const url = new URL(issued.url);
    expect(previewAddressOf(BASE, url.host)).toEqual({ sessionId: work.id, port: 5173 });
    expect(url.searchParams.get('path')).toBe('/docs');
    const [, claim] = cache.setIfAbsent.mock.calls[0];
    expect(claim).toMatchObject({
      sessionId: work.id,
      userId: 'user-1',
      target: 'preview',
      port: 5173,
    });
  });

  it('refuses with SESSIONS_035, and mints nothing, with no preview domain', async () => {
    await expect(handlerOn(undefined).execute(command())).rejects.toMatchObject({
      code: 'SESSIONS_035',
    });
    expect(cache.setIfAbsent).not.toHaveBeenCalled();
  });

  it('refuses with HOSTS_001, and mints nothing, once the host is out of reach', async () => {
    hosts.assertUsable.mockRejectedValue(new AppError(HostErrors.NOT_FOUND));

    await expect(handlerOn(BASE).execute(command())).rejects.toMatchObject({ code: 'HOSTS_001' });
    expect(cache.setIfAbsent).not.toHaveBeenCalled();
  });
});
