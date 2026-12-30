import { AllExceptionsFilter, AppError, type AppErrorOptions } from '@oppenheimer/backend-core';
import type { ErrorDefinition } from '@oppenheimer/backend-ddd';
import { expect, vi } from 'vitest';

/**
 * The problem document `AllExceptionsFilter` sends for an exception on a project route,
 * at a fixed time so two documents compare on what the error carries.
 */
export function problemOf(exception: unknown) {
  vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z'), toFake: ['Date'] });
  try {
    return new AllExceptionsFilter().toProblemDetails(exception, { instance: '/api/v1/projects' });
  } finally {
    vi.useRealTimers();
  }
}

export async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error('expected the promise to reject');
}

/**
 * The error is the named class of its catalog entry: an `AppError` with the entry's
 * code, status and title and this occurrence's detail, extensions and cause, which a
 * client reads as the problem document a plain `AppError` of the entry renders.
 */
export function expectProjectError(
  error: unknown,
  Named: new (options?: AppErrorOptions) => AppError,
  definition: ErrorDefinition,
  options: Pick<AppErrorOptions, 'detail' | 'extensions' | 'cause'>,
): void {
  expect(error).toBeInstanceOf(Named);
  if (!(error instanceof AppError)) throw new Error(`expected an AppError, got ${String(error)}`);
  const appError = error;
  expect(appError.name).toBe(Named.name);
  expect(appError.code).toBe(definition.code);
  expect(appError.getStatus()).toBe(definition.httpStatus);
  expect(appError.title).toBe(definition.message);
  expect(appError.detail).toBe(options.detail);
  expect(appError.extensions).toEqual(options.extensions ?? {});
  expect(appError.cause).toBe(options.cause);
  expect(problemOf(appError)).toEqual(problemOf(new AppError(definition, options)));
}
