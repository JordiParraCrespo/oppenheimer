import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import type { HostCredentialContext } from '../../auth/domain/scope-context.types';
import { credentialKindOf, personalCredentialOf } from '../domain/calling-credential.policy';
import { apiTokenContext } from './credential-context.spec-support';

const HOST: HostCredentialContext = {
  kind: 'host',
  credentialId: 'host-1',
  hostId: testId('host-1'),
  scopes: [],
  resourceScope: { organizationIds: null },
  expiresAt: null,
  mintingBounds: { expiresAt: null, ipAllowlist: null },
};

describe('personalCredentialOf', () => {
  it('is the credential a person called with, never a host’s', () => {
    const token = apiTokenContext();
    expect(personalCredentialOf(token)).toBe(token);
    expect(personalCredentialOf(HOST)).toBeNull();
    expect(personalCredentialOf(null)).toBeNull();
  });
});

describe('credentialKindOf', () => {
  it('names a browser session, which carries no credential, and any other by its kind', () => {
    expect(credentialKindOf(null)).toBe('session');
    expect(credentialKindOf(apiTokenContext())).toBe('api-token');
  });
});
