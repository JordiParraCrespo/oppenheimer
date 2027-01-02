import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import { repositoryTokenFactoryFake } from '../../__tests__/sessions-collaborators.spec-support';
import { SessionCheckoutEntity } from '../../domain/checkouts/session-checkout.entity';
import { WorkSessionEntity } from '../../domain/work-session.entity';
import { SessionLaunchCredentials } from '../launch/session-launch-credentials.resolver';

/**
 * A cloud session leaves no checkout on its host for git to ask a token by, so
 * its launch carries one; every other place carries nothing.
 */
function session(place: 'worktree' | 'cloud') {
  const work = WorkSessionEntity.request({
    organizationId: testId('org-acme'),
    projectId: testId('project-1'),
    createdByUserId: testId('user-1'),
    hostId: testId('host-1'),
    slug: 'bold-otter-3f9a7k',
    agent: 'claude-code',
    place,
  });
  work.attachCheckout(
    SessionCheckoutEntity.createNew({
      organizationId: work.organizationId,
      sessionId: work.id,
      installationId: 'installation-1',
      githubRepoId: '42',
      repositoryFullName: 'acme/xrp-mobile',
      directoryName: 'xrp-mobile',
      baseBranch: 'main',
      branch: 'oppenheimer/bold-otter-3f9a7k',
    }),
  );
  return work;
}

const TOKEN = { sealed: 'c2VhbGVk', expiresAt: new Date('2026-10-27T12:00:00Z') };

describe('SessionLaunchCredentials', () => {
  it('seals the cloud session’s one repository to its host', async () => {
    const seal = vi.fn().mockResolvedValue(TOKEN);
    const credentials = new SessionLaunchCredentials(
      repositoryTokenFactoryFake({
        sealed: seal,
      }),
    );

    await expect(credentials.for(session('cloud'))).resolves.toEqual({ cloud: TOKEN });
    expect(seal).toHaveBeenCalledWith('host-1', 'installation-1', 42);
  });

  it('holds a cloud launch back while the host has no key to seal to', async () => {
    const credentials = new SessionLaunchCredentials(
      repositoryTokenFactoryFake({
        sealed: vi.fn().mockResolvedValue(null),
      }),
    );

    await expect(credentials.for(session('cloud'))).resolves.toEqual({ withheld: 'host_offline' });
  });

  it('asks nothing for a worktree session: its git asks by its live checkout', async () => {
    const tokens = repositoryTokenFactoryFake();
    const credentials = new SessionLaunchCredentials(tokens);

    await expect(credentials.for(session('worktree'))).resolves.toEqual({});
    expect(tokens.sealed).not.toHaveBeenCalled();
  });
});
