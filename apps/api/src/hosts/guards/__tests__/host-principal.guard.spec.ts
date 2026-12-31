import { type HostId, toResourceScope } from '@oppenheimer/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { httpContext } from '../../../__tests__/http-context.spec-support';
import { testId } from '../../../__tests__/ids.spec-support';
import { credentialScopeFake } from '../../../auth/__tests__/auth-ports.spec-support';
import type { CredentialScopePort } from '../../../auth/application/credential-scope.port';
import type { ScopedRequest } from '../../../auth/domain/scope-context.types';
import { HOST_PRINCIPAL, type HostPrincipalRequest } from '../../decorators/current-host.decorator';
import { HostPrincipalGuard } from '../host-principal.guard';

/**
 * The whole authorization of the `/hosts/self` routes. There is no person on such a
 * request, so if this guard admitted anyone else the route would be open.
 */
describe('HostPrincipalGuard', () => {
  let request: ScopedRequest & HostPrincipalRequest;
  let credentials: Pick<CredentialScopePort, 'resolve'>;
  let guard: HostPrincipalGuard;

  const context = () => httpContext(request);

  const host = () => ({
    kind: 'host' as const,
    credentialId: 'host:host-1',
    hostId: testId<HostId>('host-1'),
    scopes: [],
    resourceScope: toResourceScope(null),
    expiresAt: null,
    mintingBounds: { expiresAt: null, ipAllowlist: null },
  });

  beforeEach(() => {
    request = { headers: {} };
    credentials = { resolve: vi.fn().mockResolvedValue(null) };
    guard = new HostPrincipalGuard(credentialScopeFake(credentials));
  });

  it('admits a host and leaves it where the route can read it', async () => {
    vi.mocked(credentials.resolve).mockResolvedValue(host());

    await expect(guard.canActivate(context())).resolves.toBe(true);
    expect(request[HOST_PRINCIPAL]).toEqual({ hostId: 'host-1' });
  });

  it('refuses a browser session', async () => {
    request.user = { id: 'jordi' };

    await expect(guard.canActivate(context())).rejects.toMatchObject({ code: 'HOSTS_005' });
    expect(request[HOST_PRINCIPAL]).toBeUndefined();
  });

  it('refuses a perfectly valid API token', async () => {
    vi.mocked(credentials.resolve).mockResolvedValue({
      kind: 'api-token',
      credentialId: 'token-1',
      userId: testId('jordi'),
      owner: {
        id: testId('jordi'),
        email: 'jordi@example.com',
        firstName: 'Jordi',
        lastName: 'P',
        role: 'user',
        isActive: true,
        emailVerified: true,
      },
      scopes: ['hosts:write'],
      resourceScope: toResourceScope(null),
      expiresAt: null,
      issuedAt: new Date(0),
      mintingBounds: { expiresAt: null, ipAllowlist: null },
    });

    await expect(guard.canActivate(context())).rejects.toMatchObject({ code: 'HOSTS_005' });
  });

  it('lets the resolver’s own rejection through', async () => {
    vi.mocked(credentials.resolve).mockRejectedValue(new Error('invalid credential'));

    await expect(guard.canActivate(context())).rejects.toThrow('invalid credential');
  });
});
