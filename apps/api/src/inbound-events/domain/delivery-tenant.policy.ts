import type { OrganizationId } from '@oppenheimer/shared';
import { isOrganizationId } from '../../auth/domain/stored-id.policy';
import type { InboundDelivery } from './external-event.types';

/**
 * The one workspace a delivery of our own making concerns: its payload carries
 * the id the endpoint or the poll read from its own row. None when it holds no
 * id at all; any other text is taken as it was stored.
 */
export function tenantNamedIn({ payload }: InboundDelivery): OrganizationId[] {
  const { organizationId } = payload;
  return isOrganizationId(organizationId) && organizationId !== '' ? [organizationId] : [];
}
