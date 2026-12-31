import { Reflector } from '@nestjs/core';
import { AppError, FakeClock, Time } from '@oppenheimer/backend-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { httpContext } from '../../../__tests__/http-context.spec-support';
import {
  credentialScopeFake,
  delegatedSessionFake,
  type RequestTenantFake,
  requestTenantFake,
} from '../../__tests__/auth-ports.spec-support';
import { AuthErrors } from '../../domain/auth.errors';
import { ApiAuthGuard } from '../api-auth.guard';
import { OptionalApiAuthGuard } from '../optional-api-auth.guard';

const NOW = new Date('2027-01-01T12:00:00.000Z');

describe('OptionalApiAuthGuard', () => {
  let guard: OptionalApiAuthGuard;
  let tenants: RequestTenantFake;

  beforeEach(() => {
    tenants = requestTenantFake({ stamp: () => ({ organizationId: null }) });
    guard = new OptionalApiAuthGuard(
      credentialScopeFake(),
      delegatedSessionFake(),
      tenants,
      new Reflector(),
      new FakeClock(Time.fromDate(NOW)),
    );
  });

  // The guards share one module graph with the other specs, so a stubbed
  // `ApiAuthGuard` must not outlive its test.
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lets an anonymous caller through with no identity', async () => {
    vi.spyOn(ApiAuthGuard.prototype, 'canActivate').mockRejectedValue(
      new AppError(AuthErrors.UNAUTHENTICATED),
    );
    const request: Record<string, unknown> = { headers: {} };

    await expect(guard.canActivate(httpContext(request))).resolves.toBe(true);
    expect(request).toMatchObject({ user: null, session: null, scopeContext: null });
    expect(tenants.stamp).toHaveBeenCalledWith(expect.anything(), request);
  });

  it('still refuses a credential that was presented and is broken', async () => {
    const broken = new AppError({ code: 'TOKEN_003', message: 'Invalid token', httpStatus: 401 });
    vi.spyOn(ApiAuthGuard.prototype, 'canActivate').mockRejectedValue(broken);

    await expect(guard.canActivate(httpContext({ headers: {} }))).rejects.toBe(broken);
  });

  it('passes an authenticated caller straight through', async () => {
    vi.spyOn(ApiAuthGuard.prototype, 'canActivate').mockResolvedValue(true);
    await expect(guard.canActivate(httpContext({ headers: {} }))).resolves.toBe(true);
  });
});
