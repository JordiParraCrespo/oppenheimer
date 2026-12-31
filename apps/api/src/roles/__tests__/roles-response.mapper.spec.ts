import { Paginated } from '@oppenheimer/backend-ddd';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { RoleEntity } from '../domain/role.entity';
import { Permission } from '../domain/value-objects/permission.value-object';
import { RoleResponseMapper } from '../dtos/roles-response.mapper';

const reviewer = RoleEntity.create({
  id: 'role-1',
  createdAt: new Date('2026-12-01T10:00:00.000Z'),
  updatedAt: new Date('2026-12-02T10:00:00.000Z'),
  props: {
    name: 'reviewer',
    description: 'Reads the projects',
    isSystem: false,
    organizationId: testId('org-1'),
    permissions: [Permission.fromDefinition({ action: 'read', subject: 'Project' })],
  },
});

describe('RoleResponseMapper.toNumberedPageResponse', () => {
  it('answers the second page of 41 roles, each whole, with where it stands', () => {
    const page = new Paginated({ count: 41, limit: 20, page: 2, data: [reviewer] });

    expect(new RoleResponseMapper().toNumberedPageResponse(page)).toEqual({
      data: [
        {
          id: 'role-1',
          name: 'reviewer',
          description: 'Reads the projects',
          isSystem: false,
          organizationId: 'org-1',
          permissions: [expect.objectContaining({ action: 'read', subject: 'Project' })],
          createdAt: '2026-12-01T10:00:00.000Z',
          updatedAt: '2026-12-02T10:00:00.000Z',
        },
      ],
      meta: { total: 41, page: 2, limit: 20, totalPages: 3 },
    });
  });
});
