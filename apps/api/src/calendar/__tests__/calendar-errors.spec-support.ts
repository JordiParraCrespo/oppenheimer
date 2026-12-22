import { CacheService } from '@oppenheimer/backend-cache';
import { AllExceptionsFilter, AppError, type AppErrorOptions } from '@oppenheimer/backend-core';
import type { ErrorDefinition } from '@oppenheimer/backend-ddd/domain';
import { expect, type Mock, vi } from 'vitest';
import type { CalendarConnectionRepositoryPort } from '../database/calendar-connection.repository.port';
import type { CalendarEventRepositoryPort } from '../database/calendar-event.repository.port';
import type { CalendarProviderPort } from '../infrastructure/calendar-provider.port';
import type { TokenSealerPort } from '../infrastructure/token-sealer.port';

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

type Fake<Port> = { [K in keyof Port]: Mock<Extract<Port[K], (...args: never[]) => unknown>> };

/**
 * Fresh fakes of the calendar's ports for one test: only the methods a spec passes
 * answer, any other throws naming itself, so a handler that starts reaching a port
 * somewhere new fails its spec instead of reading `undefined`.
 */
export function calendarEventRepositoryFake(
  answers: Partial<CalendarEventRepositoryPort> = {},
): Fake<CalendarEventRepositoryPort> {
  const name = (method: string) => `CalendarEventRepositoryPort.${method}`;
  return {
    findInRange: vi.fn(answers.findInRange ?? unexpected(name('findInRange'))),
    findOneById: vi.fn(answers.findOneById ?? unexpected(name('findOneById'))),
    insert: vi.fn(answers.insert ?? unexpected(name('insert'))),
    save: vi.fn(answers.save ?? unexpected(name('save'))),
    delete: vi.fn(answers.delete ?? unexpected(name('delete'))),
  };
}

export function calendarConnectionRepositoryFake(
  answers: Partial<CalendarConnectionRepositoryPort> = {},
): Fake<CalendarConnectionRepositoryPort> {
  const name = (method: string) => `CalendarConnectionRepositoryPort.${method}`;
  return {
    findAllOwn: vi.fn(answers.findAllOwn ?? unexpected(name('findAllOwn'))),
    findOwnById: vi.fn(answers.findOwnById ?? unexpected(name('findOwnById'))),
    insert: vi.fn(answers.insert ?? unexpected(name('insert'))),
    save: vi.fn(answers.save ?? unexpected(name('save'))),
    markRevoked: vi.fn(answers.markRevoked ?? unexpected(name('markRevoked'))),
    fillSubject: vi.fn(answers.fillSubject ?? unexpected(name('fillSubject'))),
    delete: vi.fn(answers.delete ?? unexpected(name('delete'))),
  };
}

export function calendarProviderFake(
  answers: Partial<CalendarProviderPort> = {},
): Fake<CalendarProviderPort> {
  const name = (method: string) => `CalendarProviderPort.${method}`;
  return {
    isConfigured: vi.fn(answers.isConfigured ?? unexpected(name('isConfigured'))),
    authorizationUrl: vi.fn(answers.authorizationUrl ?? unexpected(name('authorizationUrl'))),
    exchange: vi.fn(answers.exchange ?? unexpected(name('exchange'))),
    listEvents: vi.fn(answers.listEvents ?? unexpected(name('listEvents'))),
    revoke: vi.fn(answers.revoke ?? unexpected(name('revoke'))),
  };
}

export function tokenSealerFake(answers: Partial<TokenSealerPort> = {}): Fake<TokenSealerPort> {
  const name = (method: string) => `TokenSealerPort.${method}`;
  return {
    isConfigured: vi.fn(answers.isConfigured ?? unexpected(name('isConfigured'))),
    seal: vi.fn(answers.seal ?? unexpected(name('seal'))),
    open: vi.fn(answers.open ?? unexpected(name('open'))),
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
