import { describe, expect, it } from 'vitest';
import { OrganizationAuthMapper } from '../infrastructure/organization-auth.mapper';
import { OrganizationUpstreamFailedError } from '../infrastructure/organization-error.util';

const CREATED = '2024-01-01T00:00:00.000Z';
const LATER = '2024-02-01T00:00:00.000Z';

const organization = {
  id: 'org1',
  name: 'Acme',
  slug: 'acme',
  logo: null,
  metadata: null,
  createdAt: CREATED,
};
const member = {
  id: 'm1',
  organizationId: 'org1',
  userId: 'u1',
  role: 'owner',
  createdAt: CREATED,
  user: null,
};
const memberUser = {
  id: 'u1',
  name: 'Alice',
  email: 'a@b.com',
  image: null,
  firstName: '',
  lastName: '',
  isActive: true,
  emailVerified: false,
};
const invitation = {
  id: 'inv1',
  organizationId: 'org1',
  email: 'invitee@x.com',
  role: null,
  status: 'pending',
  teamId: null,
  inviterId: 'u1',
  expiresAt: LATER,
  createdAt: CREATED,
};
const workspace = {
  id: 'team1',
  name: 'Engineering',
  organizationId: 'org1',
  createdAt: CREATED,
  updatedAt: null,
};
const workspaceMember = { id: 'tm1', teamId: 'team1', userId: 'u1', createdAt: CREATED };

const shapes = {
  organization: { valid: organization, read: OrganizationAuthMapper.toOrganization },
  member: { valid: member, read: OrganizationAuthMapper.toMember },
  memberUser: { valid: memberUser, read: OrganizationAuthMapper.toMemberUser },
  invitation: { valid: invitation, read: OrganizationAuthMapper.toInvitation },
  workspace: { valid: workspace, read: OrganizationAuthMapper.toWorkspace },
  workspaceMember: { valid: workspaceMember, read: OrganizationAuthMapper.toWorkspaceMember },
};

function failureOf(read: () => unknown): unknown {
  try {
    return { answered: JSON.stringify(read()) };
  } catch (error) {
    return error;
  }
}

describe('a Better Auth answer missing what its shape needs', () => {
  // The old conversions answered 200 with the text "undefined", or a null date.
  it.each([
    ['organization', ['id', 'name', 'slug', 'createdAt']],
    ['member', ['id', 'organizationId', 'userId', 'role', 'createdAt']],
    ['memberUser', ['id']],
    [
      'invitation',
      ['id', 'organizationId', 'email', 'status', 'inviterId', 'expiresAt', 'createdAt'],
    ],
    ['workspace', ['id', 'name', 'organizationId', 'createdAt']],
    ['workspaceMember', ['id', 'teamId', 'userId', 'createdAt']],
  ] as const)('refuses a %s without each of %j', (shape, required) => {
    const { valid, read } = shapes[shape];
    for (const field of required) {
      const failure = failureOf(() => read({ ...valid, [field]: undefined }));
      expect(failure, field).toBeInstanceOf(OrganizationUpstreamFailedError);
      expect(failure, field).toMatchObject({
        code: 'ORG_016',
        cause: { message: `Better Auth answered no usable "${field}"` },
      });
    }
  });

  it.each([
    ['organization', 'createdAt', 'yesterday'],
    ['invitation', 'expiresAt', '2024-02-30T00:00:00.000Z'],
    ['invitation', 'teamId', {}],
    ['workspace', 'updatedAt', new Date(Number.NaN)],
  ] as const)('refuses a %s whose %s is malformed', (shape, field, value) => {
    const { valid, read } = shapes[shape];
    expect(failureOf(() => read({ ...valid, [field]: value }))).toBeInstanceOf(
      OrganizationUpstreamFailedError,
    );
  });

  // Better Auth answers null for an organization or team its write did not find.
  it('refuses no record at all', () => {
    expect(failureOf(() => OrganizationAuthMapper.toOrganization(null))).toBeInstanceOf(
      OrganizationUpstreamFailedError,
    );
  });

  it('refuses a full organization for one malformed member', () => {
    const answer = { ...organization, members: [member, { ...member, userId: undefined }] };
    expect(failureOf(() => OrganizationAuthMapper.toFullOrganization(answer))).toBeInstanceOf(
      OrganizationUpstreamFailedError,
    );
  });

  // The account id goes on to grant roles: "undefined" would be who is granted.
  it('refuses an accepted invitation that names no account', () => {
    expect(
      failureOf(() => OrganizationAuthMapper.toAcceptedInvitation({ invitation, member: null })),
    ).toBeInstanceOf(OrganizationUpstreamFailedError);
  });
});

describe('a valid Better Auth answer', () => {
  it.each(Object.entries(shapes))('keeps the JSON of a %s, nulls included', (_, shape) => {
    expect(JSON.stringify(shape.read(shape.valid))).toBe(JSON.stringify(shape.valid));
  });
});
