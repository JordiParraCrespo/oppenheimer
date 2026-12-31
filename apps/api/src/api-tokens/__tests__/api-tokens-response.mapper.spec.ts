import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { ApiTokenEntity } from '../domain/api-token.entity';
import { ApiTokenResponseMapper } from '../dtos/api-tokens-response.mapper';

/** The secret is shown once, by the mint; a listing that carried it would leak every token. */
describe('ApiTokenResponseMapper', () => {
  it('shows the secret of a token just minted, and in no other answer', () => {
    const { token, secret } = ApiTokenEntity.issue({
      userId: testId('user-1'),
      name: 'CI deploy',
      scopes: ['users:read'],
      now: new Date('2026-01-01T00:00:00Z'),
    });
    const mapper = new ApiTokenResponseMapper();

    expect(mapper.toCreatedResponse(token, secret)).toEqual({
      ...mapper.toResponse(token),
      token: secret,
    });
    expect(JSON.stringify(mapper.toResponse(token))).not.toContain(secret);
    expect(mapper.toResponse(token)).toMatchObject({ name: 'CI deploy', scopes: ['users:read'] });
  });
});
