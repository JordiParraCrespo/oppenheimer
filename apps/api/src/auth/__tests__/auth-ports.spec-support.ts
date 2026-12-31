import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { AbilityPort } from '../application/ability.port';
import type { AuthFailureLimiterPort } from '../application/auth-failure-limiter.port';
import type { CredentialOwnerPort } from '../application/credential-owner.port';
import type { CredentialScopePort } from '../application/credential-scope.port';
import type { OrganizationErasurePort } from '../application/organization-erasure.port';
import type { RequestTenantPort } from '../application/request-tenant.port';
import type { SessionCachePort } from '../application/session-cache.port';
import type { SessionSelectionRepositoryPort } from '../database/session-selection.repository.port';
import type { CredentialVerifierPort } from '../infrastructure/credential-verifier.port';
import type { DelegatedSessionPort } from '../infrastructure/delegated-session.port';

/**
 * The auth module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type DelegatedSessionFake = PortFake<DelegatedSessionPort>;

export function delegatedSessionFake(
  answers: Partial<DelegatedSessionPort> = {},
): DelegatedSessionFake {
  const fake = fakeOf<DelegatedSessionPort>('DelegatedSessionPort');
  return fake.track({
    resolveSessionToken: vi.fn(
      answers.resolveSessionToken ?? fake.unexpected('resolveSessionToken'),
    ),
    invalidate: vi.fn(answers.invalidate ?? fake.unexpected('invalidate')),
    invalidateForUser: vi.fn(answers.invalidateForUser ?? fake.unexpected('invalidateForUser')),
  });
}

export type CredentialScopeFake = PortFake<CredentialScopePort>;

export function credentialScopeFake(
  answers: Partial<CredentialScopePort> = {},
): CredentialScopeFake {
  const fake = fakeOf<CredentialScopePort>('CredentialScopePort');
  return fake.track({
    resolve: vi.fn(answers.resolve ?? fake.unexpected('resolve')),
    resolveSession: vi.fn(answers.resolveSession ?? fake.unexpected('resolveSession')),
    rateLimitKey: vi.fn(answers.rateLimitKey ?? fake.unexpected('rateLimitKey')),
  });
}

export type CredentialOwnerFake = PortFake<CredentialOwnerPort>;

export function credentialOwnerFake(
  answers: Partial<CredentialOwnerPort> = {},
): CredentialOwnerFake {
  const fake = fakeOf<CredentialOwnerPort>('CredentialOwnerPort');
  return fake.track({
    findActiveOwner: vi.fn(answers.findActiveOwner ?? fake.unexpected('findActiveOwner')),
    requireActiveOwner: vi.fn(answers.requireActiveOwner ?? fake.unexpected('requireActiveOwner')),
  });
}

export type SessionCacheFake = PortFake<SessionCachePort>;

export function sessionCacheFake(answers: Partial<SessionCachePort> = {}): SessionCacheFake {
  const fake = fakeOf<SessionCachePort>('SessionCachePort');
  return fake.track({
    refreshUser: vi.fn(answers.refreshUser ?? fake.unexpected('refreshUser')),
    evictUser: vi.fn(answers.evictUser ?? fake.unexpected('evictUser')),
    revokeOtherSessions: vi.fn(
      answers.revokeOtherSessions ?? fake.unexpected('revokeOtherSessions'),
    ),
  });
}

export type SessionSelectionRepositoryFake = PortFake<SessionSelectionRepositoryPort>;

export function sessionSelectionRepositoryFake(
  answers: Partial<SessionSelectionRepositoryPort> = {},
): SessionSelectionRepositoryFake {
  const fake = fakeOf<SessionSelectionRepositoryPort>('SessionSelectionRepositoryPort');
  return fake.track({
    selectWhereNone: vi.fn(answers.selectWhereNone ?? fake.unexpected('selectWhereNone')),
    moveFrom: vi.fn(answers.moveFrom ?? fake.unexpected('moveFrom')),
  });
}

export type OrganizationErasureFake = PortFake<OrganizationErasurePort>;

export function organizationErasureFake(
  answers: Partial<OrganizationErasurePort> = {},
): OrganizationErasureFake {
  const fake = fakeOf<OrganizationErasurePort>('OrganizationErasurePort');
  return fake.track({
    eraseUnlessHeld: vi.fn(answers.eraseUnlessHeld ?? fake.unexpected('eraseUnlessHeld')),
  });
}

export type AbilityFake = PortFake<AbilityPort>;

export function abilityFake(answers: Partial<AbilityPort> = {}): AbilityFake {
  const fake = fakeOf<AbilityPort>('AbilityPort');
  return fake.track({
    forRequest: vi.fn(answers.forRequest ?? fake.unexpected('forRequest')),
    permissionsForUser: vi.fn(answers.permissionsForUser ?? fake.unexpected('permissionsForUser')),
  });
}

export type CredentialVerifierFake = PortFake<CredentialVerifierPort>;

export function credentialVerifierFake(
  answers: Partial<CredentialVerifierPort> = {},
): CredentialVerifierFake {
  const fake = fakeOf<CredentialVerifierPort>('CredentialVerifierPort');
  return fake.track({
    verifyOAuthGrant: vi.fn(answers.verifyOAuthGrant ?? fake.unexpected('verifyOAuthGrant')),
    verifySession: vi.fn(answers.verifySession ?? fake.unexpected('verifySession')),
    signedSessionCookie: vi.fn(
      answers.signedSessionCookie ?? fake.unexpected('signedSessionCookie'),
    ),
  });
}

export type AuthFailureLimiterFake = PortFake<AuthFailureLimiterPort>;

export function authFailureLimiterFake(
  answers: Partial<AuthFailureLimiterPort> = {},
): AuthFailureLimiterFake {
  const fake = fakeOf<AuthFailureLimiterPort>('AuthFailureLimiterPort');
  return fake.track({
    recordFailure: vi.fn(answers.recordFailure ?? fake.unexpected('recordFailure')),
    recordSuccess: vi.fn(answers.recordSuccess ?? fake.unexpected('recordSuccess')),
    retryAfter: vi.fn(answers.retryAfter ?? fake.unexpected('retryAfter')),
  });
}

export type RequestTenantFake = PortFake<RequestTenantPort>;

export function requestTenantFake(answers: Partial<RequestTenantPort> = {}): RequestTenantFake {
  const fake = fakeOf<RequestTenantPort>('RequestTenantPort');
  return fake.track({
    stamp: vi.fn(answers.stamp ?? fake.unexpected('stamp')),
  });
}
