import { CacheService } from '@oppenheimer/backend-cache';
import { AllExceptionsFilter, AppError, type AppErrorOptions } from '@oppenheimer/backend-core';
import type { ErrorDefinition } from '@oppenheimer/backend-ddd/domain';
import { expect, vi } from 'vitest';

/**
 * The problem document `AllExceptionsFilter` sends for an exception on a calendar
 * route, at a fixed time so two documents compare on what the error carries.
 */
export function calendarProblemOf(exception: unknown) {
  vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z'), toFake: ['Date'] });
  try {
    return new AllExceptionsFilter().toProblemDetails(exception, { instance: '/api/v1/calendar' });
  } finally {
    vi.useRealTimers();
  }
}

export async function calendarRejectionOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error('expected the promise to reject');
}

/**
 * The error is the named class of its `CalendarErrors` entry, with this occurrence's
 * detail, and reads to a client as the problem a plain `AppError` of the entry does.
 */
export function expectCalendarError(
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
  expect(calendarProblemOf(error)).toEqual(calendarProblemOf(new AppError(definition, options)));
}

function unexpected(method: string) {
  return (): never => {
    throw new Error(`${method} was called, and this test did not expect it`);
  };
}

/**
 * A cache that answers only the two calls the connect state makes, as told; every
 * other call throws. `take` is generic over what was stored, so the scripted claim is
 * handed back as the caller's type, which is what a real cache does with its JSON.
 */
export class ScriptedStateCache extends CacheService {
  constructor(private readonly answers: { stored?: boolean; claim?: unknown } = {}) {
    super();
  }

  async setIfAbsent<T>(_key: string, _value: T, _ttlSeconds: number): Promise<boolean> {
    if (this.answers.stored === undefined) return unexpected('CacheService.setIfAbsent')();
    return this.answers.stored;
  }

  async take<T>(_key: string): Promise<T | undefined> {
    if (!('claim' in this.answers)) return unexpected('CacheService.take')();
    return this.answers.claim as T | undefined;
  }

  async get<T>(_key: string): Promise<T | undefined> {
    return unexpected('CacheService.get')();
  }

  async mget<T>(_keys: string[]): Promise<(T | undefined)[]> {
    return unexpected('CacheService.mget')();
  }

  async set<T>(_key: string, _value: T, _ttlSeconds: number): Promise<void> {
    return unexpected('CacheService.set')();
  }

  async del(_key: string): Promise<void> {
    return unexpected('CacheService.del')();
  }

  async getOrSet<T>(_key: string, _ttlSeconds: number, _load: () => Promise<T>): Promise<T> {
    return unexpected('CacheService.getOrSet')();
  }

  async setMax(_key: string, _value: number, _ttlSeconds: number): Promise<number> {
    return unexpected('CacheService.setMax')();
  }

  async incrementBy(_key: string, _by: number, _ttlSeconds: number): Promise<number> {
    return unexpected('CacheService.incrementBy')();
  }

  async delIfEqual<T>(_key: string, _value: T): Promise<boolean> {
    return unexpected('CacheService.delIfEqual')();
  }

  async setWithinLimit(_entry: unknown, _value: unknown, _ttlSeconds: number): Promise<boolean> {
    return unexpected('CacheService.setWithinLimit')();
  }
}
