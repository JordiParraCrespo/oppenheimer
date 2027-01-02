import { describe, expect, it } from 'vitest';
import { accountOfIdToken } from '../google-id-token';

/**
 * The account a token response is for. What breaks if this regresses: a grant
 * is stored without the `sub` that tells one account from another, or one
 * without an address is accepted.
 */
describe('accountOfIdToken', () => {
  const token = (claims: object) =>
    `header.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.signature`;

  it('reads the subject and the address', () => {
    expect(accountOfIdToken(token({ sub: '1098', email: 'ana@example.com' }))).toEqual({
      subject: '1098',
      email: 'ana@example.com',
    });
  });

  it('is nothing without a token, a subject or an address', () => {
    expect(accountOfIdToken(undefined)).toBeNull();
    expect(accountOfIdToken('not-a-jwt')).toBeNull();
    expect(accountOfIdToken('header.not-json.signature')).toBeNull();
    expect(accountOfIdToken(token({ email: 'ana@example.com' }))).toBeNull();
    expect(accountOfIdToken(token({ sub: '1098' }))).toBeNull();
  });
});
