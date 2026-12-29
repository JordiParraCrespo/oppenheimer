import { AllExceptionsFilter } from '@oppenheimer/backend-core';
import { describe, expect, it, vi } from 'vitest';
import { httpContext } from '../../__tests__/http-context.spec-support';
import { AdminUpstreamFailedError } from '../infrastructure/admin-error.util';
import { AdminUserMapper } from '../infrastructure/admin-user.mapper';

const CREATED = '2024-01-01T00:00:00.000Z';

const user = {
  id: 'u1',
  email: 'a@b.com',
  name: 'Alice',
  role: 'admin',
  emailVerified: true,
  banned: true,
  banReason: 'spam',
  banExpires: new Date('2024-02-01T00:00:00.000Z'),
  createdAt: new Date(CREATED),
};
const session = {
  id: 's1',
  userId: 'u1',
  expiresAt: new Date('2024-02-01T00:00:00.000Z'),
  ipAddress: '127.0.0.1',
  userAgent: 'curl',
  createdAt: new Date(CREATED),
};

/** Better Auth's answer with one field replaced; `undefined` leaves it out. */
const answer = (valid: object, field: string, value: unknown) => ({ ...valid, [field]: value });

function failureOf(read: () => unknown): unknown {
  try {
    return { answered: JSON.stringify(read()) };
  } catch (error) {
    return error;
  }
}

describe('a Better Auth answer missing what an account or session needs', () => {
  // The old conversions answered 200 with the text "undefined", or a null date.
  it.each([
    ['id', undefined],
    ['id', null],
    ['email', undefined],
    ['createdAt', undefined],
    ['createdAt', null],
    ['createdAt', 'yesterday'],
    ['banExpires', 'never'],
  ])('refuses a user whose %s is %s', (field, value) => {
    const read = () => AdminUserMapper.fromEnvelope({ user: answer(user, field, value) });
    expect(failureOf(read)).toBeInstanceOf(AdminUpstreamFailedError);
  });

  it.each([
    ['id', undefined],
    ['userId', undefined],
    ['expiresAt', new Date(Number.NaN)],
    ['createdAt', undefined],
  ])('refuses a session whose %s is %s', (field, value) => {
    const read = () => AdminUserMapper.toSessionsResponse([session, answer(session, field, value)]);
    expect(failureOf(read)).toBeInstanceOf(AdminUpstreamFailedError);
  });

  it('answers the documented problem, naming the field in the log alone', () => {
    const error = failureOf(() => AdminUserMapper.toResponse(answer(user, 'id', undefined)));
    const json = vi.fn();
    const host = httpContext(
      { originalUrl: '/api/v1/admin/users/u1' },
      { response: { status: () => ({ contentType: () => ({ json }) }) } },
    );
    new AllExceptionsFilter().catch(error, host);

    const [[problem]] = json.mock.calls;
    expect(problem).toMatchObject({
      type: 'https://oppenheimer.dev/errors#admin_008',
      title: 'The admin service failed to handle this request',
      status: 502,
      code: 'ADMIN_008',
    });
    expect(JSON.stringify(problem)).not.toContain('"id"');
    expect(error).toMatchObject({ cause: { message: 'Better Auth answered no usable "id"' } });
  });
});

describe('a valid Better Auth answer', () => {
  it('keeps the JSON of a user, whether dates arrive as Dates or ISO text', () => {
    const json = JSON.stringify({ ...user, banExpires: '2024-02-01T00:00:00.000Z' });
    expect(JSON.stringify(AdminUserMapper.toResponse(user))).toBe(json);
    expect(JSON.stringify(AdminUserMapper.toResponse(JSON.parse(json)))).toBe(json);
  });

  it('keeps the JSON of a user who was never banned', () => {
    const { banReason: _reason, banExpires: _expires, role: _role, ...plain } = user;
    expect(JSON.stringify(AdminUserMapper.toResponse({ ...plain, banned: null }))).toBe(
      `{"id":"u1","email":"a@b.com","name":"Alice","role":null,"emailVerified":true,"banned":false,"banReason":null,"banExpires":null,"createdAt":"${CREATED}"}`,
    );
  });

  it('keeps the JSON of a session', () => {
    expect(JSON.stringify(AdminUserMapper.toSessionResponse(session))).toBe(
      JSON.stringify(session),
    );
  });
});
