import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { SessionCheckoutMapper } from '../database/session-checkout.mapper';
import { WorkSessionMapper } from '../database/work-session.mapper';
import { SessionCheckoutEntity } from '../domain/checkouts/session-checkout.entity';
import { WorkSessionEntity } from '../domain/work-session.entity';
import { storedSession } from './session-rows.spec-support';

/** A session as its row and its checkouts' rows hold it: reading one is no change to it. */
describe('a session loaded from its rows', () => {
  // The regression: attaching each checkout stamped the entity, so a session with
  // a repository answered the moment it was read as the moment it last changed.
  it('keeps the row’s last change, with a checkout attached', () => {
    const work = WorkSessionEntity.request({
      organizationId: testId('org-acme'),
      projectId: testId('project-1'),
      createdByUserId: testId('user-1'),
      hostId: testId('host-1'),
      slug: 'bold-otter-3f9a7k',
      agent: 'claude-code',
    });
    const checkout = SessionCheckoutEntity.createNew({
      organizationId: work.organizationId,
      sessionId: work.id,
      installationId: 'installation-1',
      githubRepoId: '1',
      repositoryFullName: 'acme/xrp-mobile',
      directoryName: 'xrp-mobile',
      baseBranch: 'main',
      branch: 'oppenheimer/bold-otter-3f9a7k',
    });
    const changedAt = new Date('2026-12-01T09:00:00.000Z');
    const mapper = new WorkSessionMapper();
    const record = Object.assign(mapper.toPersistence(work), {
      createdAt: changedAt,
      updatedAt: changedAt,
    });

    const loaded = mapper.toDomain(record, [SessionCheckoutMapper.toPersistence(checkout)]);

    expect(loaded.checkouts).toHaveLength(1);
    expect(loaded.updatedAt).toEqual(changedAt);
  });
});

describe('the origin of a stored session', () => {
  // Read as a person's, an automation's session would wait on somebody.
  it('is the one its row names', () => {
    const mapper = new WorkSessionMapper();
    const record = mapper.toPersistence(
      storedSession(testId('session-1'), { origin: 'automation' }),
    );
    expect(mapper.toDomain(record, []).origin).toBe('automation');
  });
});
