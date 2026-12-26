import type { CallHandler } from '@nestjs/common';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import { UserContextInterceptor } from '../user-context.interceptor';

function loggerWith(assign: PinoLogger['assign']) {
  const logger = new PinoLogger({});
  vi.spyOn(logger, 'assign').mockImplementation(assign);
  return logger;
}

const next: CallHandler = { handle: vi.fn() };

function intercept(request: Record<string, unknown>, assign = vi.fn()) {
  new UserContextInterceptor(loggerWith(assign)).intercept(
    new ExecutionContextHost([request]),
    next,
  );
  return assign;
}

describe('UserContextInterceptor', () => {
  it('assigns the user id once a guard has resolved the session', () => {
    const assign = intercept({ user: { id: 'user-1' } });

    expect(assign).toHaveBeenCalledWith({ userId: 'user-1' });
  });

  it('includes the effective scopes of a scoped credential', () => {
    const assign = intercept({
      user: { id: 'user-1' },
      scopeContext: { scopes: ['users:read', 'users:write'] },
    });

    expect(assign).toHaveBeenCalledWith({
      userId: 'user-1',
      scopes: ['users:read', 'users:write'],
    });
  });

  it('assigns nothing for unauthenticated requests', () => {
    expect(intercept({})).not.toHaveBeenCalled();
    expect(intercept({ user: null })).not.toHaveBeenCalled();
  });

  it('skips non-http executions', () => {
    const assign = vi.fn();
    const context = new ExecutionContextHost([{ user: { id: 'user-1' } }]);
    context.setType('ws');

    new UserContextInterceptor(loggerWith(assign)).intercept(context, next);

    expect(assign).not.toHaveBeenCalled();
  });

  it('tolerates routes outside the request-logger scope', () => {
    const assign = vi.fn(() => {
      throw new Error('unable to assign extra fields out of request scope');
    });

    expect(() => intercept({ user: { id: 'user-1' } }, assign)).not.toThrow();
  });
});
