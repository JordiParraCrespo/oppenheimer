import { defineResource } from '@oppenheimer/backend-authz';
import { Paginated } from '@oppenheimer/backend-ddd';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { AccessGrantEntity } from '../domain/access-grant.entity';
import { AccessGrantResponseMapper, toResourceDto } from '../dtos/authz-response.mapper';

const grant = AccessGrantEntity.create({
  id: 'grant-1',
  createdAt: new Date('2026-12-01T10:00:00.000Z'),
  updatedAt: new Date('2026-12-01T10:00:00.000Z'),
  props: {
    organizationId: testId('org-1'),
    principalType: 'user',
    principalId: 'user-2',
    resourceType: 'Project',
    resourceId: 'project-1',
    grantedBy: 'user-1',
    expiresAt: new Date('2027-01-01T00:00:00.000Z'),
  },
});

describe('AccessGrantResponseMapper.toPageResponse', () => {
  it('answers the second page of 41 grants, each whole, with where it stands', () => {
    const page = new Paginated({ count: 41, limit: 20, page: 2, data: [grant] });

    expect(new AccessGrantResponseMapper().toPageResponse(page)).toEqual({
      data: [
        {
          id: 'grant-1',
          organizationId: 'org-1',
          principalType: 'user',
          principalId: 'user-2',
          resourceType: 'Project',
          resourceId: 'project-1',
          grantedBy: 'user-1',
          expiresAt: '2027-01-01T00:00:00.000Z',
          createdAt: '2026-12-01T10:00:00.000Z',
        },
      ],
      meta: { total: 41, page: 2, limit: 20, totalPages: 3 },
    });
  });
});

describe('toResourceDto', () => {
  it('answers all a resource declares of itself but its columns', () => {
    const project = defineResource({
      subject: 'Project',
      label: 'Projects',
      group: 'control-plane',
      actions: [
        { name: 'delete', label: 'Delete', sensitive: true },
        { name: 'read', sensitive: false },
      ],
      fields: ['name'],
      keys: { organization: 'organizationId' },
      scopes: ['organization'],
      credentialScope: 'projects',
    });

    expect(toResourceDto(project)).toStrictEqual({
      subject: 'Project',
      label: 'Projects',
      group: 'control-plane',
      actions: [
        { name: 'delete', label: 'Delete', sensitive: true },
        { name: 'read', sensitive: false },
      ],
      fields: ['name'],
      scopes: ['organization'],
      credentialScope: 'projects',
    });
  });

  // `toStrictEqual`: a key that is there and undefined is one the resource declared.
  it('leaves out what a resource does not declare', () => {
    const plain = defineResource({
      subject: 'Role',
      label: 'Roles',
      group: 'platform',
      actions: [{ name: 'read' }],
      keys: {},
      scopes: [],
    });

    expect(toResourceDto(plain)).toStrictEqual({
      subject: 'Role',
      label: 'Roles',
      group: 'platform',
      actions: [{ name: 'read' }],
      scopes: [],
    });
  });
});
