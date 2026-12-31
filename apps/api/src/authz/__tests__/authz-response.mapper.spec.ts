import { Paginated } from '@oppenheimer/backend-ddd';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { AccessGrantEntity } from '../domain/access-grant.entity';
import { AccessGrantResponseMapper } from '../dtos/authz-response.mapper';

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
