import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { Some } from 'oxide.ts';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { workSessionRepositoryFake } from '../../../__tests__/session-repository.spec-support';
import { storedSession } from '../../../__tests__/session-rows.spec-support';
import { sessionDispatchFake } from '../../../__tests__/sessions-ports.spec-support';
import { SessionLoaderResolver } from '../../../application/session-loader.resolver';
import { SessionCheckoutEntity } from '../../../domain/checkouts/session-checkout.entity';
import { SESSION_EVENT_KINDS } from '../../../domain/session-state.policy';
import { RemoveCheckoutCommand } from '../remove-checkout.command';
import { RemoveCheckoutCommandHandler } from '../remove-checkout.command-handler';

/** Removing a checkout deletes a worktree on somebody's machine: the named one, once. */

const SCOPE = {
  userId: testId<UserId>('user-1'),
  organizationId: testId<OrganizationId>('org-1'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

const checkout = (directoryName: string) =>
  SessionCheckoutEntity.createNew({
    organizationId: testId('org-1'),
    sessionId: testId('s1'),
    installationId: 'installation-1',
    githubRepoId: '42',
    repositoryFullName: `acme/${directoryName}`,
    directoryName,
    baseBranch: 'main',
    branch: 'fix/env',
  });

function harness(checkouts: SessionCheckoutEntity[]) {
  const sessions = workSessionRepositoryFake({
    findOneById: async () => Some(storedSession(testId('s1'), { checkouts })),
    retireCheckout: async () => ({ accepted: [], rejected: [], appended: [] }),
  });
  const dispatch = sessionDispatchFake({
    removeCheckout: async () => ({ delivered: true, hints: [] }),
  });
  const handler = new RemoveCheckoutCommandHandler(
    new SessionLoaderResolver(sessions),
    sessions,
    dispatch,
  );
  return {
    remove: (checkoutId: string) =>
      handler.execute(
        new RemoveCheckoutCommand({ scope: SCOPE, sessionId: testId('s1'), checkoutId }),
      ),
    sessions,
    dispatch,
  };
}

describe('RemoveCheckoutCommandHandler', () => {
  it('retires the checkout asked for and has the host remove that one', async () => {
    const [web, api] = [checkout('web'), checkout('api')];
    const { remove, sessions, dispatch } = harness([web, api]);
    await remove(api.id);

    const [, retired, entries] = sessions.retireCheckout.mock.calls[0];
    expect(retired).toBe(api);
    expect(entries).toEqual([
      expect.objectContaining({
        kind: SESSION_EVENT_KINDS.CHECKOUT_REMOVED,
        payload: { checkoutId: api.id, directoryName: 'api' },
      }),
    ]);
    expect(dispatch.removeCheckout.mock.calls[0][1]).toBe(api);
  });

  it('refuses one the session does not have, or removed already, and tells the host nothing', async () => {
    const gone = checkout('web');
    gone.remove(new Date('2026-12-01T00:00:00Z'));
    const { remove, sessions, dispatch } = harness([gone]);
    for (const id of [gone.id, 'another-session’s']) {
      await expect(remove(id)).rejects.toMatchObject({ code: 'SESSIONS_003' });
    }
    expect(sessions.retireCheckout).not.toHaveBeenCalled();
    expect(dispatch.removeCheckout).not.toHaveBeenCalled();
  });
});
