import { describe, expect, it } from 'vitest';
import { unmappedIpAddress } from './ip-address';

describe('unmappedIpAddress', () => {
  it('unwraps an IPv4-mapped address, whatever its case', () => {
    expect(unmappedIpAddress('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(unmappedIpAddress('::FFFF:203.0.113.7')).toBe('203.0.113.7');
  });

  it('leaves every other address as it is', () => {
    for (const address of ['203.0.113.7', '2001:db8::1', '::ffff:cb00:7107', 'x::ffff:1.2.3.4']) {
      expect(unmappedIpAddress(address)).toBe(address);
    }
  });
});
