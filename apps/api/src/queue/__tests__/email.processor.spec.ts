import { Logger } from '@nestjs/common';
import { Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { EmailRateLimitedError } from '@oppenheimer/backend-email';
import { I18nService } from '@oppenheimer/backend-i18n';
import en from '@oppenheimer/translations/en/index.json';
import es from '@oppenheimer/translations/es/index.json';
import type { Job } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';
import { emailServiceFake } from '../../__tests__/platform-fakes.spec-support';
import { queueFake } from '../../__tests__/store-fakes.spec-support';
import { localeResolverFake } from '../../profile/__tests__/profile-collaborators.spec-support';
import { EmailProcessor } from '../infrastructure/email.processor';
import { EmailJobMapper } from '../infrastructure/email-job.mapper';

const NOW = new Date('2027-01-01T12:00:00.000Z');

function setup() {
  const email = {
    sendPasswordReset: vi.fn(),
    sendEmailVerification: vi.fn(),
    sendWelcome: vi.fn(),
    sendInvitation: vi.fn(),
    sendAction: vi.fn(),
  };
  const locales = {
    resolveForRecipient: vi.fn().mockResolvedValue({ locale: 'es', timeZone: 'UTC' }),
    resolveForEmailRecipient: vi.fn().mockResolvedValue({ locale: 'en', timeZone: 'UTC' }),
  };
  const i18n = new I18nService({
    bundles: { en, es },
    defaultLocale: 'en',
    defaultTimeZone: 'UTC',
    onMissingKey: () => {},
  });
  const queue = queueFake({ rateLimit: vi.fn(async (_ms: number) => undefined) });
  const processor = new EmailProcessor(
    emailServiceFake(email),
    i18n,
    localeResolverFake(locales),
    new EmailJobMapper(),
    queue,
    new FakeClock(Time.fromDate(NOW)),
  );
  return { email, locales, processor, queue };
}

describe('EmailProcessor', () => {
  it('holds the whole queue until the provider’s reset, without spending an attempt', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { email, processor, queue } = setup();
    const resetAt = Time.fromDate(NOW).add(Duration.seconds(30)).toDate();
    email.sendWelcome.mockRejectedValue(
      new EmailRateLimitedError('quota of ana@example.com', resetAt),
    );

    // BullMQ's `RateLimitError` puts the job back to wait instead of failing it;
    // a plain rethrow would spend one of the five attempts on the same refusal.
    await expect(
      processor.process({
        id: 'job-9',
        name: 'welcome',
        data: { to: 'ana@example.com', name: 'Ana' },
      } as Job),
    ).rejects.toThrow('bullmq:rateLimitExceeded');
    expect(queue.rateLimit.mock.calls).toEqual([[30_000]]);
    // The provider's adapter only throws, so this is the refusal's one report.
    expect(warn.mock.calls).toStrictEqual([
      [
        {
          message: 'Email provider rate limit: holding the queue',
          jobId: 'job-9',
          jobName: 'welcome',
          holdMs: 30_000,
          resetAt: resetAt.toISOString(),
        },
      ],
    ]);
    warn.mockRestore();
  });

  it('lets any other send failure take the job’s ordinary retry', async () => {
    const { email, processor, queue } = setup();
    email.sendWelcome.mockRejectedValue(new Error('SMTP down'));

    await expect(
      processor.process({
        id: 'job-10',
        name: 'welcome',
        data: { to: 'ana@example.com', name: 'Ana' },
      } as Job),
    ).rejects.toThrow('SMTP down');
    expect(queue.rateLimit).not.toHaveBeenCalled();
  });

  it.each([
    { attemptsMade: 0, attempts: 5, logged: 0 },
    { attemptsMade: 4, attempts: 5, logged: 1 },
    { attemptsMade: 0, attempts: undefined, logged: 1 },
  ])(
    'logs a job it cannot read once, on its last attempt ($attemptsMade made of $attempts)',
    async ({ attemptsMade, attempts, logged }) => {
      const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      const { processor } = setup();

      await expect(
        processor.process({
          id: 'job-11',
          name: 'welcome',
          data: { to: 'ana@example.com' },
          attemptsMade,
          opts: { attempts },
        } as Job),
      ).rejects.toThrow('Email job refused: invalid name');
      expect(error.mock.calls).toStrictEqual(
        Array.from({ length: logged }, () => [
          {
            message: 'Email job refused',
            jobId: 'job-11',
            jobName: 'welcome',
            reason: 'invalid name',
          },
        ]),
      );
      error.mockRestore();
    },
  );

  it('renders transactional mail in the language the recipient saved', async () => {
    const { email, locales, processor } = setup();

    await processor.process({
      id: 'job-1',
      name: 'password-reset',
      data: { to: 'ana@example.com', userId: 'user-1', url: 'https://example.com/reset' },
    } as Job);

    expect(locales.resolveForRecipient).toHaveBeenCalledWith('user-1');
    expect(email.sendPasswordReset).toHaveBeenCalledWith(
      'ana@example.com',
      expect.objectContaining({ locale: 'es', subject: 'Restablece tu contraseña' }),
    );
  });

  it('resolves an invitation by its address, since the invitee may have no account', async () => {
    const { email, locales, processor } = setup();

    await processor.process({
      id: 'job-2',
      name: 'invitation',
      data: {
        to: 'new@example.com',
        organizationName: 'Acme',
        inviterName: 'Adri',
        role: 'member',
        url: 'https://example.com/invite',
      },
    } as Job);

    expect(locales.resolveForEmailRecipient).toHaveBeenCalledWith('new@example.com');
    expect(locales.resolveForRecipient).not.toHaveBeenCalled();
    expect(email.sendInvitation).toHaveBeenCalledWith(
      'new@example.com',
      expect.objectContaining({ locale: 'en', subject: "You're invited to Acme" }),
    );
  });

  it('sends a host notice as an action email carrying the API’s own copy', async () => {
    // The email package has no host template: the subject and the host id in
    // the closing come from the API's mapper, or the notice goes out blank.
    const { email, processor } = setup();

    await processor.process({
      id: 'job-3',
      name: 'host-paired',
      data: {
        to: 'ana@example.com',
        userId: 'user-1',
        hostId: 'host-1',
        hostName: 'Dev box',
        fingerprint: 'abcdef0123456789'.repeat(4),
        url: 'https://app.oppenheimer.dev',
      },
    } as Job);

    expect(email.sendAction).toHaveBeenCalledWith(
      'ana@example.com',
      expect.objectContaining({
        locale: 'es',
        subject: 'Se ha emparejado un equipo nuevo con tu cuenta',
        closingText: expect.stringContaining('DELETE /v1/hosts/host-1'),
      }),
    );
  });
});
