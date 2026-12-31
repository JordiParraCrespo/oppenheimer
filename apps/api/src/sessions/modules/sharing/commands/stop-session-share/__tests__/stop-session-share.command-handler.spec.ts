import { None, type Option, Some } from 'oxide.ts';
import { describe, expect, it } from 'vitest';
import { workSessionRepositoryFake } from '../../../../../__tests__/session-repository.spec-support';
import { storedSession } from '../../../../../__tests__/session-rows.spec-support';
import { SessionLoaderResolver } from '../../../../../application/session-loader.resolver';
import type { WorkSessionEntity } from '../../../../../domain/work-session.entity';
import { sessionShareRepositoryFake } from '../../../__tests__/sharing-ports.spec-support';
import { SessionShareEntity } from '../../../domain/session-share.entity';
import { StopSessionShareCommand } from '../stop-session-share.command';
import { StopSessionShareCommandHandler } from '../stop-session-share.command-handler';

/** Stopping a share takes a terminal back from everybody it was opened to. */

const SCOPE = {
  userId: 'user-2',
  organizationId: 'org-1',
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

const share = () =>
  SessionShareEntity.share({
    now: new Date(),
    organizationId: 'org-1',
    sessionId: 's1',
    sharedByUserId: 'user-1',
    settings: { audience: 'link', access: 'read', lifetime: null },
  });

function harness(work: Option<WorkSessionEntity>, found: Option<SessionShareEntity>) {
  const sessions = workSessionRepositoryFake({ findOneById: async () => work });
  const shares = sessionShareRepositoryFake({
    findOneBySession: async () => found,
    delete: async () => undefined,
  });
  return {
    handler: new StopSessionShareCommandHandler(new SessionLoaderResolver(sessions), shares),
    shares,
  };
}

const command = () => new StopSessionShareCommand({ scope: SCOPE, sessionId: 's1' });

describe('StopSessionShareCommandHandler', () => {
  it.each([
    ['live', storedSession('s1')],
    ['closed', storedSession('s1', { state: 'resolved' })],
  ])('deletes the share of a %s session, whichever member made it', async (_what, work) => {
    const shared = share();
    const { handler, shares } = harness(Some(work), Some(shared));
    await handler.execute(command());

    expect(shares.findOneBySession).toHaveBeenCalledWith('org-1', 's1');
    expect(shares.delete).toHaveBeenCalledWith(shared);
  });

  it('is done already for a session that is not shared', async () => {
    const { handler, shares } = harness(Some(storedSession('s1')), None);
    await expect(handler.execute(command())).resolves.toBeUndefined();
    expect(shares.delete).not.toHaveBeenCalled();
  });

  it('deletes nothing for a session outside the caller’s scope', async () => {
    const { handler, shares } = harness(None, Some(share()));
    await expect(handler.execute(command())).rejects.toMatchObject({ code: 'SESSIONS_001' });
    expect(shares.delete).not.toHaveBeenCalled();
  });
});
