/**
 * The launch spec carries the session's creator as its git author, read through
 * the users module's port; the relay dispatch spec covers the frame.
 */
import { None, Some } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import type { UserRepositoryPort } from '../../users/database/user.repository.port';
import type { CloudTaskFactory } from '../application/cloud-task.factory';
import { SessionLaunchSpecFactory } from '../application/session-launch.factory';
import type { SessionLaunchCredentials } from '../application/session-launch-credentials.resolver';
import type { WorkSessionEntity } from '../domain/work-session.entity';

const session = {
  organizationId: '7d2e1c8f-3e4b-4a6c-9f0d-1b2c3d4e5f6a',
  createdByUserId: 'user-b',
  place: 'worktree',
  slug: 'bold-otter-3f9a7k',
  branch: 'oppenheimer/bold-otter-3f9a7k',
} as unknown as WorkSessionEntity;

function factory(users: UserRepositoryPort): SessionLaunchSpecFactory {
  return new SessionLaunchSpecFactory(
    { slugOf: vi.fn().mockResolvedValue('jordi'), isMember: vi.fn(), ownedBy: vi.fn() },
    { for: vi.fn().mockResolvedValue({}) } as unknown as SessionLaunchCredentials,
    { forLaunch: vi.fn().mockResolvedValue({}) } as unknown as CloudTaskFactory,
    users,
  );
}

describe('SessionLaunchSpecFactory', () => {
  // On a host several accounts paired, the creator's name is what tells one
  // account's commits from another's: every launch carries it.
  it("carries the session's creator as its git author", async () => {
    const users = {
      findOneById: vi
        .fn()
        .mockResolvedValue(
          Some({ firstName: 'B', lastName: 'Person', email: 'b@example.com', emailVerified: true }),
        ),
    } as unknown as UserRepositoryPort;
    const spec = await factory(users).build(session);
    expect(users.findOneById).toHaveBeenCalledWith('user-b');
    expect(spec.gitAuthor).toEqual({ name: 'B Person', email: 'b@example.com' });
  });

  it('carries none for a creator it cannot find, leaving the host its own git', async () => {
    const users = { findOneById: vi.fn().mockResolvedValue(None) } as unknown as UserRepositoryPort;
    expect((await factory(users).build(session)).gitAuthor).toBeUndefined();
  });
});
