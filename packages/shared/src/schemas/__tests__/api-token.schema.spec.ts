import { describe, expect, it } from 'vitest';
import { SCOPES } from '../../scopes/index.js';
import { createApiTokenSchema } from '../api-token.schema.js';
import { refusedAt } from './refused-at.spec-support.js';

const withAllowlist = (address: string) =>
  refusedAt(createApiTokenSchema, { name: 'CI', scopes: [SCOPES[0]], ipAllowlist: [address] });

/** An entry nothing can match would lock its token out, so it is refused when the token is made. */
describe('a token’s source addresses', () => {
  it.each([
    '10.0.0.1',
    '10.0.0.0/8',
    '10.0.0.0/32',
    ' 10.0.0.1 ',
    '::1',
    '2001:db8::/128',
    '::ffff:10.0.0.1',
  ])('take %j', (address) => {
    expect(withAllowlist(address)).toEqual([]);
  });

  it.each([
    '10.0.0.0/33',
    '2001:db8::/129',
    '10.0.0.0/8/8',
    '10.0.0.0/',
    '10.0.0.0/x',
    '10.0.0',
    'example.com',
    'x10.0.0.1',
    '10.0.0.1x',
    'host:80',
    '::1g',
    '2001:db8::/1000',
  ])('refuse %j', (address) => {
    expect(withAllowlist(address)).toEqual(['ipAllowlist.0']);
  });
});
