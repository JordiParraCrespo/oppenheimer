import { QueryBase } from '@oppenheimer/backend-ddd';

export class FindSharedArtifactQuery extends QueryBase {
  constructor(readonly slug: string) {
    super();
  }
}
