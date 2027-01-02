import { Paginated } from '@oppenheimer/backend-ddd';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { userRoleCursor } from '../application/user-role-cursor.policy';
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

const answered = {
  id: 'role-1',
  name: 'reviewer',
  description: 'Reads the projects',
  isSystem: false,
  organizationId: 'org-1',
  permissions: [expect.objectContaining({ action: 'read', subject: 'Project' })],
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-02T10:00:00.000Z',
};

describe('RoleResponseMapper.toNumberedPageResponse', () => {
  it('answers the second page of 41 roles, each whole, with where it stands', () => {
    const page = new Paginated({ count: 41, limit: 20, page: 2, data: [reviewer] });

    expect(new RoleResponseMapper().toNumberedPageResponse(page)).toEqual({
      data: [answered],
      meta: { total: 41, page: 2, limit: 20, totalPages: 3 },
    });
  });
});

describe('RoleResponseMapper.toPageResponse', () => {
  const mapper = new RoleResponseMapper();

  it('answers a page of a person’s roles, each whole, with the cursor its next page is read by', () => {
    const last = { key: 'reviewer', id: 'b8a4c2d0-1e2f-4a3b-8c4d-5e6f7a8b9c0d' };

    const { data, meta } = mapper.toPageResponse({ items: [reviewer], next: last, total: 41 }, 20);

    expect(data).toEqual([answered]);
    expect(meta).toEqual({ limit: 20, nextCursor: expect.any(String), total: 41 });
    expect(userRoleCursor.decode(meta.nextCursor ?? '')).toEqual(last);
  });

  it('answers no cursor on the last page', () => {
    const { meta } = mapper.toPageResponse({ items: [reviewer], next: null, total: 1 }, 20);

    expect(meta).toEqual({ limit: 20, nextCursor: null, total: 1 });
  });
});

describe('RoleResponseMapper.toResponse', () => {
  it('answers a system role as one, of no workspace and with no description', () => {
    const owner = RoleEntity.create({
      id: 'role-2',
      props: {
        name: 'owner',
        description: null,
        isSystem: true,
        organizationId: null,
        permissions: [],
      },
    });

    expect(new RoleResponseMapper().toResponse(owner)).toMatchObject({
      description: null,
      isSystem: true,
      organizationId: null,
      permissions: [],
    });
  });

  it('answers what narrows a permission: its fields, conditions and refusal', () => {
    const narrowed = {
      action: 'update',
      subject: 'Project',
      fields: ['name'],
      conditions: { organizationId: 'org-1' },
      inverted: true,
      reason: 'Only the name',
    };
    const role = RoleEntity.create({
      id: 'role-3',
      props: {
        name: 'namer',
        description: null,
        isSystem: false,
        organizationId: testId('org-1'),
        permissions: [Permission.fromDefinition(narrowed)],
      },
    });

    expect(new RoleResponseMapper().toResponse(role).permissions).toEqual([narrowed]);
  });
});
