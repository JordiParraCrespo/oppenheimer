import { describe, expect, it } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import {
  HOST_PRINCIPAL,
  type HostPrincipalRequest,
  hostPrincipalOf,
} from '../current-host.decorator';

describe('hostPrincipalOf', () => {
  it('returns the host the guard admitted', () => {
    const request: HostPrincipalRequest = { [HOST_PRINCIPAL]: { hostId: testId('host-1') } };

    expect(hostPrincipalOf(request)).toBe('host-1');
  });

  it('refuses rather than returning undefined when no guard ran', () => {
    expect(() => hostPrincipalOf({})).toThrowError(expect.objectContaining({ code: 'HOSTS_005' }));
  });
});
