import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { OrganizationMapper } from '../database/organization.mapper';
import type { OrganizationOrmEntity } from '../database/organization.orm-entity';

const row = (metadata: string | null): OrganizationOrmEntity => ({
  id: testId('org-1'),
  name: 'Acme',
  slug: 'acme',
  logo: null,
  metadata,
  roleVersion: 3,
  createdAt: new Date('2026-01-01T00:00:00Z'),
});

describe('OrganizationMapper.toOrganization', () => {
  it('reads the row without what only the app keeps on it', () => {
    expect(OrganizationMapper.toOrganization(row(null))).toStrictEqual({
      id: 'org-1',
      name: 'Acme',
      slug: 'acme',
      logo: null,
      metadata: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    });
  });

  // Better Auth keeps the metadata as text; one bad row must not fail the list.
  it('reads the metadata out of its text, and text that is no JSON as none', () => {
    expect(OrganizationMapper.toOrganization(row('{"plan":"pro"}')).metadata).toEqual({
      plan: 'pro',
    });
    expect(OrganizationMapper.toOrganization(row('{plan')).metadata).toBeNull();
  });
});
