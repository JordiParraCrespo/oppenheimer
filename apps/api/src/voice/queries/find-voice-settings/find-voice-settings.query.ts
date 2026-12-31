import { QueryBase } from '@oppenheimer/backend-ddd';
import type { OrganizationId } from '@oppenheimer/shared';

export class FindVoiceSettingsQuery extends QueryBase {
  constructor(readonly organizationId: OrganizationId) {
    super();
  }
}
