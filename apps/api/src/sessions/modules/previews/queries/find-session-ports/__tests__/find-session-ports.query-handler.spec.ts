import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { Some } from 'oxide.ts';
import { beforeEach, describe, expect, it } from 'vitest';
import { testId } from '../../../../../../__tests__/ids.spec-support';
import { hostAccessFake } from '../../../../../../hosts/__tests__/hosts-ports.spec-support';
import { workSessionRepositoryFake } from '../../../../../__tests__/session-repository.spec-support';
import { SessionLoaderResolver } from '../../../../../application/session-loader.resolver';
import { WorkSessionEntity } from '../../../../../domain/work-session.entity';
import {
  type SessionPortsFake,
  sessionPortsFake,
} from '../../../__tests__/previews-ports.spec-support';
import type { SessionPortsOutcome } from '../../../application/session-ports.port';
import { FindSessionPortsQuery } from '../find-session-ports.query';
import { FindSessionPortsQueryHandler } from '../find-session-ports.query-handler';

/**
 * The Browser tab's read: a host with no link, or a runner that cannot list
 * ports, is a state the tab draws, not a failure; only a runner that does not
 * answer in time is one (`SESSIONS_031`). The session's own host is the one
 * asked, about this session.
 */

const SCOPE = {
  userId: testId<UserId>('user-1'),
  organizationId: testId<OrganizationId>('org-acme'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

describe('FindSessionPortsQueryHandler', () => {
  let outcome: SessionPortsOutcome;
  let ports: SessionPortsFake;
  let handler: FindSessionPortsQueryHandler;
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
    const sessions = workSessionRepositoryFake({ findOneById: async () => Some(work) });
    ports = sessionPortsFake({ list: async () => outcome });
    handler = new FindSessionPortsQueryHandler(
      new SessionLoaderResolver(sessions),
      hostAccessFake({ assertUsable: async () => ({ probedTools: null }) }),
      ports,
    );
  });

  const read = () =>
    handler.execute(new FindSessionPortsQuery({ scope: SCOPE, sessionId: work.id }));

  it("lists the session's ports, asking its own host about it", async () => {
    outcome = { kind: 'listed', ports: [{ port: 5173, process: 'node' }] };

    await expect(read()).resolves.toEqual({
      state: 'listed',
      ports: [{ port: 5173, process: 'node' }],
    });
    expect(ports.list).toHaveBeenCalledWith('host-1', work.id);
  });

  it('answers an offline host, or a runner that cannot list, as a state with no ports', async () => {
    outcome = { kind: 'host_offline' };
    await expect(read()).resolves.toEqual({ state: 'host_offline', ports: [] });
    outcome = { kind: 'failed', code: 'PORT_003' };
    await expect(read()).resolves.toEqual({ state: 'not_supported', ports: [] });
  });

  it('refuses with SESSIONS_031 when the host does not answer in time', async () => {
    outcome = { kind: 'timed_out' };
    await expect(read()).rejects.toMatchObject({ code: 'SESSIONS_031' });
  });
});
