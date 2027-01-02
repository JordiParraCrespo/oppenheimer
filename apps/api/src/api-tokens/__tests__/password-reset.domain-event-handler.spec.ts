/**
 * A password reset takes back the tokens issued up to the reset, however late
 * the outbox delivers it: judged by the delivery's time instead, it would take
 * the token the owner made after recovering the account. That a failure is
 * retried is `src/__tests__/password-reset-listeners.spec.ts`.
 */
import { Logger } from '@nestjs/common';
import { FakeClock, Time } from '@oppenheimer/backend-core';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { PasswordResetDomainEvent } from '../../auth/domain/events/password-reset.domain-event';
import { PasswordResetDomainEventHandler } from '../application/event-handlers/password-reset.domain-event-handler';
import { apiTokenRepositoryFake } from './api-tokens-ports.spec-support';

describe('PasswordResetDomainEventHandler', () => {
  it('revokes, at the instant of the delivery, what was issued up to the reset', async () => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const resetAt = '2026-03-03T09:00:00.000Z';
    const now = Time.fromDate(new Date('2026-03-03T10:00:00Z'));
    const apiTokens = apiTokenRepositoryFake({ revokeIssuedBefore: async () => 0 });

    await new PasswordResetDomainEventHandler(apiTokens, new FakeClock(now)).handle(
      new PasswordResetDomainEvent({ aggregateId: 'user-1', userId: testId('user-1'), resetAt }),
    );

    expect(apiTokens.revokeIssuedBefore).toHaveBeenCalledWith(
      'user-1',
      new Date(resetAt),
      now.toDate(),
    );
  });
});
