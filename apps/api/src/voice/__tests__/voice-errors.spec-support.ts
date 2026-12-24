import { AllExceptionsFilter, AppError, type AppErrorOptions } from '@oppenheimer/backend-core';
import type { ErrorDefinition } from '@oppenheimer/backend-ddd';
import { expect, vi } from 'vitest';

/**
 * The problem document `AllExceptionsFilter` sends for an exception on a voice route,
 * at a fixed time so two documents compare on what the error carries.
 */
export function voiceProblemOf(exception: unknown) {
  vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z'), toFake: ['Date'] });
  try {
    return new AllExceptionsFilter().toProblemDetails(exception, { instance: '/api/v1/voice' });
  } finally {
    vi.useRealTimers();
  }
}

export async function voiceRejectionOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error('expected the promise to reject');
}

/**
 * The error is the named class of its `VoiceErrors` entry, with this occurrence's
 * detail, and reads to a client as the problem a plain `AppError` of the entry does.
 */
export function expectVoiceError(
  error: unknown,
  Named: new (options?: AppErrorOptions) => AppError,
  definition: ErrorDefinition,
  options: Pick<AppErrorOptions, 'detail' | 'extensions' | 'cause'> = {},
): void {
  expect(error).toBeInstanceOf(Named);
  if (!(error instanceof AppError)) throw new Error(`expected an AppError, got ${String(error)}`);
  expect(error.name).toBe(Named.name);
  expect(error.code).toBe(definition.code);
  expect(error.getStatus()).toBe(definition.httpStatus);
  expect(error.detail).toBe(options.detail);
  expect(error.extensions).toEqual(options.extensions ?? {});
  expect(error.cause).toBe(options.cause);
  expect(voiceProblemOf(error)).toEqual(voiceProblemOf(new AppError(definition, options)));
}
