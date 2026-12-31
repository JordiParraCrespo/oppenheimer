import { describe, expect, it } from 'vitest';
import { CurrentCredentialResponseMapper } from '../dtos/current-credential-response.mapper';
import { apiTokenContext } from './credential-context.spec-support';

/** What a client reads to learn its own reach: the MCP server filters its tools by it. */
describe('CurrentCredentialResponseMapper', () => {
  const mapper = new CurrentCredentialResponseMapper();
  const user = { id: 'user-1', email: 'ada@example.com' };

  it('describes a token by its kind, its organizations and when it ends', () => {
    expect(
      mapper.toResponse(user, apiTokenContext(), {
        grantedScopes: ['hosts:write'],
        effectiveScopes: ['hosts:read'],
      }),
    ).toEqual({
      kind: 'api-token',
      userId: 'user-1',
      email: 'ada@example.com',
      grantedScopes: ['hosts:write'],
      effectiveScopes: ['hosts:read'],
      organizationIds: ['org-1'],
      expiresAt: '2027-03-01T00:00:00.000Z',
    });
  });

  it('describes a browser session as bound to nothing', () => {
    expect(
      mapper.toResponse(user, null, { grantedScopes: null, effectiveScopes: ['hosts:read'] }),
    ).toMatchObject({
      kind: 'session',
      grantedScopes: null,
      organizationIds: null,
      expiresAt: null,
    });
  });
});
