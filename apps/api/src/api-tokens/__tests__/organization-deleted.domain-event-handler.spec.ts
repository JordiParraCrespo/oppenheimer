/**
 * A deleted organization takes the tokens pinned to it with it. The revocation
 * must reach the outbox relay when it fails, so the delivery is retried. Which
 * rows are revoked is `token-revocation.integration.spec.ts`.
 */
import { Logger } from '@nestjs/common';
import { FakeClock, Time } from '@oppenheimer/backend-core';
import { describe, expect, it, vi } from 'vitest';
import { OrganizationDeletedDomainEventHandler } from '../application/event-handlers/organization-deleted.domain-event-handler';
import { apiTokenRepositoryFake } from './api-tokens-ports.spec-support';

describe('OrganizationDeletedDomainEventHandler', () => {
  const now = Time.fromDate(new Date('2026-03-03T10:00:00Z'));

  it('revokes at the instant of the delivery, for the organization of the event', async () => {
    const apiTokens = apiTokenRepositoryFake({ revokeAllPinnedTo: async () => ['token-1'] });

    await new OrganizationDeletedDomainEventHandler(apiTokens, new FakeClock(now)).handle({
      aggregateId: 'org-1',
    });

    expect(apiTokens.revokeAllPinnedTo).toHaveBeenCalledWith('org-1', now.toDate());
  });

  it('logs the tokens it ended, and nothing when there were none', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const deliver = (revoked: string[]) =>
      new OrganizationDeletedDomainEventHandler(
        apiTokenRepositoryFake({ revokeAllPinnedTo: async () => revoked }),
        new FakeClock(now),
      ).handle({ aggregateId: 'org-1' });

    await deliver([]);
    expect(log).not.toHaveBeenCalled();
    await deliver(['token-1']);
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-1', tokenIds: ['token-1'] }),
    );
    log.mockRestore();
  });

  it('lets a failed revocation reach the relay', async () => {
    const failure = new Error('database down');
    const apiTokens = apiTokenRepositoryFake({
      revokeAllPinnedTo: async () => {
        throw failure;
      },
    });

    await expect(
      new OrganizationDeletedDomainEventHandler(apiTokens, new FakeClock(now)).handle({
        aggregateId: 'org-1',
      }),
    ).rejects.toBe(failure);
  });
});
