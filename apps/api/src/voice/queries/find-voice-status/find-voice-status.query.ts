import { QueryBase } from '@oppenheimer/backend-ddd';
import type { OrganizationId } from '@oppenheimer/shared';

export class FindVoiceStatusQuery extends QueryBase {
  constructor(readonly organizationId: OrganizationId | null) {
    super();
  }
}
