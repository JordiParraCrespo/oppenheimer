import { Reflector } from '@nestjs/core';
import type { OrganizationId } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { httpContext } from '../../__tests__/http-context.spec-support';
import { testId } from '../../__tests__/ids.spec-support';
import { FeatureFlagErrors } from '../domain/feature-flags.errors';
import { FeatureFlagGuard, REQUIRE_FLAG_KEY } from '../guards/feature-flag.guard';
import { flagEvaluatorFake } from './feature-flags-ports.spec-support';

const contextFor = (handler: () => void, request: object) => httpContext(request, { handler });

/** An evaluator that turns the flag on for one organization only. */
function guardFor(organizationId: OrganizationId) {
  const evaluator = flagEvaluatorFake({
    isEnabled: (_key, context) => context.organizationId === organizationId,
  });
  return { guard: new FeatureFlagGuard(new Reflector(), evaluator), evaluator };
}

describe('FeatureFlagGuard', () => {
  const gated = () => {};
  Reflect.defineMetadata(REQUIRE_FLAG_KEY, 'api_token_creation', gated);

  it('lets an ungated route through without evaluating anything', () => {
    const { guard, evaluator } = guardFor(testId('org-1'));
    expect(guard.canActivate(contextFor(() => {}, {}))).toBe(true);
    expect(evaluator.isEnabled).not.toHaveBeenCalled();
  });

  it('serves a gated route to a caller the flag is on for, evaluated on their identity', () => {
    const { guard, evaluator } = guardFor(testId('org-1'));
    const request = {
      user: { id: 'u1', email: 'ada@acme.com', role: 'user' },
      tenant: { organizationId: 'org-1' },
    };

    expect(guard.canActivate(contextFor(gated, request))).toBe(true);
    expect(evaluator.isEnabled).toHaveBeenCalledWith(
      'api_token_creation',
      expect.objectContaining({ userId: 'u1', organizationId: 'org-1', email: 'ada@acme.com' }),
    );
  });

  it.each([
    ['another organization', { user: { id: 'u2' }, tenant: { organizationId: 'org-2' } }],
    ['an anonymous caller', {}],
  ])('refuses %s with the catalog code, not a bare 403', (_who, request) => {
    const { guard } = guardFor(testId('org-1'));
    expect(() => guard.canActivate(contextFor(gated, request))).toThrow(
      expect.objectContaining({ code: FeatureFlagErrors.FEATURE_DISABLED.code }),
    );
  });
});
