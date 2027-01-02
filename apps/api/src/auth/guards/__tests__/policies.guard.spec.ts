import { Reflector } from '@nestjs/core';
import { NO_POLICY_KEY } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import { defineAbilitiesFromPermissions } from '@oppenheimer/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { httpContext, routeDeclaring } from '../../../__tests__/http-context.spec-support';
import { abilityFake } from '../../__tests__/auth-ports.spec-support';
import type { AbilityPort } from '../../application/ability.port';
import { CHECK_POLICIES_KEY } from '../../decorators/check-policies.decorator';
import { AuthErrors } from '../../domain/auth.errors';
import { PoliciesGuard } from '../policies.guard';

/** Metadata the route under test declares, under the keys its decorators write. */
type Metadata = Record<string, unknown>;

function contextWith(request: object, metadata: Metadata) {
  return httpContext(request, { handler: routeDeclaring(metadata) });
}

describe('PoliciesGuard', () => {
  let abilities: AbilityPort;

  beforeEach(() => {
    abilities = abilityFake({
      forRequest: vi
        .fn()
        .mockResolvedValue(
          defineAbilitiesFromPermissions([{ action: 'read', subject: 'Project' }]),
        ),
    });
  });

  it('allows a route whose policy the caller satisfies', async () => {
    const guard = new PoliciesGuard(new Reflector(), abilities);

    await expect(
      guard.canActivate(
        contextWith(
          { user: { id: 'u1' } },
          { [CHECK_POLICIES_KEY]: [{ action: 'read', subject: 'Project' }] },
        ),
      ),
    ).resolves.toBe(true);
  });

  it('denies a route whose policy the caller does not satisfy', async () => {
    const guard = new PoliciesGuard(new Reflector(), abilities);

    const error = await guard
      .canActivate(
        contextWith(
          { user: { id: 'u1' } },
          { [CHECK_POLICIES_KEY]: [{ action: 'delete', subject: 'Project' }] },
        ),
      )
      .catch((thrown: AppError) => thrown);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe(AuthErrors.FORBIDDEN.code);
  });

  it('rejects a route that declares no policy at all', async () => {
    // The regression this guard exists to prevent: before, an undeclared route
    // was reachable by any authenticated caller.
    const guard = new PoliciesGuard(new Reflector(), abilities);

    await expect(guard.canActivate(contextWith({ user: { id: 'u1' } }, {}))).rejects.toMatchObject({
      code: AuthErrors.ROUTE_HAS_NO_POLICY.code,
    });
  });

  it('allows a route with an explicit reasoned exemption', async () => {
    const guard = new PoliciesGuard(new Reflector(), abilities);

    await expect(
      guard.canActivate(
        contextWith(
          { user: { id: 'u1' } },
          { [NO_POLICY_KEY]: 'returns the caller’s own profile' },
        ),
      ),
    ).resolves.toBe(true);
  });

  it('reports a missing principal as unauthenticated, not forbidden', async () => {
    const guard = new PoliciesGuard(new Reflector(), abilities);

    const error = await guard
      .canActivate(
        contextWith({}, { [CHECK_POLICIES_KEY]: [{ action: 'read', subject: 'Project' }] }),
      )
      .catch((thrown: AppError) => thrown);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe(AuthErrors.UNAUTHENTICATED.code);
  });

  it('builds the ability once, from the request alone: the organization is the tenant stamped on it', async () => {
    const guard = new PoliciesGuard(new Reflector(), abilities);
    const request = {
      user: { id: 'u1' },
      params: { orgId: 'org-b' },
      tenant: { organizationId: 'org-b' },
    };

    await guard.canActivate(
      contextWith(request, { [CHECK_POLICIES_KEY]: [{ action: 'read', subject: 'Project' }] }),
    );

    expect(abilities.forRequest).toHaveBeenCalledTimes(1);
    expect(abilities.forRequest).toHaveBeenCalledWith(request);
    expect(vi.mocked(abilities.forRequest).mock.calls[0]).toHaveLength(1);
  });
});
