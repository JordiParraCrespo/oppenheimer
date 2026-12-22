import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmailRateLimitedError } from './email.errors';
import { ResendEmailService, rateLimitResetOf } from './resend-email.service';

/**
 * When Resend will take mail again decides how long the email queue is held. A
 * refusal misread as "not about rate" spends the job's retries and drops the
 * mail; one misread as "about rate" holds every email for nothing.
 */

const NOW = Date.parse('2026-10-06T12:00:00.000Z');

describe('rateLimitResetOf', () => {
  it('honours the wait Resend names on a per-second refusal', () => {
    expect(
      rateLimitResetOf(
        { name: 'rate_limit_exceeded', statusCode: 429 },
        { 'Retry-After': '3' },
        NOW,
      ),
    ).toEqual(new Date(NOW + 3_000));
  });

  it('waits a second when a 429 names no wait', () => {
    expect(rateLimitResetOf({ name: 'rate_limit_exceeded', statusCode: 429 }, null, NOW)).toEqual(
      new Date(NOW + 1_000),
    );
  });

  it('holds a spent quota until Resend resets it: the next UTC day, or month', () => {
    expect(rateLimitResetOf({ name: 'daily_quota_exceeded', statusCode: 429 }, null, NOW)).toEqual(
      new Date('2026-10-07T00:00:00.000Z'),
    );
    expect(
      rateLimitResetOf({ name: 'monthly_quota_exceeded', statusCode: 429 }, null, NOW),
    ).toEqual(new Date('2026-11-01T00:00:00.000Z'));
  });

  it('leaves every other refusal to the job’s ordinary retry', () => {
    expect(
      rateLimitResetOf({ name: 'invalid_from_address', statusCode: 422 }, null, NOW),
    ).toBeNull();
  });
});

/**
 * What a send logs, through Resend's own client over a stubbed `fetch`. What
 * breaks this: the recipient, the subject or Resend's words in a record, or a
 * refusal for rate reported here as well as by the worker that holds the queue.
 */
describe('what a send logs', () => {
  const TO = 'ana@example.com';
  const invitation = {
    subject: 'Ana invited you to Payroll',
    url: 'https://example.com/invite/secret',
    locale: 'en',
    benefits: [],
  } as Parameters<ResendEmailService['sendInvitation']>[1];
  const service = () =>
    new ResendEmailService({
      get: (key: string) => (key === 'email.resendApiKey' ? 're_test' : undefined),
    } as unknown as ConfigService);
  const answers = (status: number, body: unknown) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json(body, { status })),
    );
  let logs: Record<'debug' | 'warn' | 'error', ReturnType<typeof vi.spyOn>>;

  beforeEach(() => {
    logs = {
      debug: vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined),
      warn: vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined),
      error: vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined),
    };
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('errors once with the kind of mail and Resend’s code, and throws', async () => {
    answers(422, { name: 'validation_error', statusCode: 422, message: `Invalid \`to\`: ${TO}` });

    await expect(service().sendInvitation(TO, invitation)).rejects.toThrow('Resend failed to send');

    expect(logs.error.mock.calls).toStrictEqual([
      [
        {
          message: 'Resend failed to send an email',
          kind: 'invitation',
          code: 'validation_error',
          status: 422,
        },
      ],
    ]);
    expect(logs.warn).not.toHaveBeenCalled();
  });

  it('leaves a refusal for rate to the worker: thrown, not logged', async () => {
    answers(429, { name: 'rate_limit_exceeded', statusCode: 429, message: 'Too many requests' });

    await expect(service().sendInvitation(TO, invitation)).rejects.toBeInstanceOf(
      EmailRateLimitedError,
    );

    for (const spy of Object.values(logs)) expect(spy).not.toHaveBeenCalled();
  });

  it('says only at debug that a mail went, by its kind and Resend’s id', async () => {
    answers(200, { id: 'mail-1' });

    await service().sendInvitation(TO, invitation);

    expect(logs.debug.mock.calls).toStrictEqual([
      [{ message: 'Resend sent an email', kind: 'invitation', emailId: 'mail-1' }],
    ]);
    expect(logs.warn).not.toHaveBeenCalled();
    expect(logs.error).not.toHaveBeenCalled();
  });
});
