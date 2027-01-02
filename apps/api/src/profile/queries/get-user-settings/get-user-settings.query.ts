import { QueryBase } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';

export class GetUserSettingsQuery extends QueryBase {
  readonly userId: UserId;

  constructor(userId: UserId) {
    super();
    this.userId = userId;
  }
}
