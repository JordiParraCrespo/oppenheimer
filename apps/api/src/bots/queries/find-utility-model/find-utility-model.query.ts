import { QueryBase } from '@oppenheimer/backend-ddd';

export class FindUtilityModelQuery extends QueryBase {
  constructor(readonly organizationId: string) {
    super();
  }
}
