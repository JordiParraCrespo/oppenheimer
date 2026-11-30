import { QueryBase } from '@oppenheimer/backend-ddd';

export class FindArtifactsQuery extends QueryBase {
  constructor(
    /** The request's workspace; null when it acts in none. */
    readonly organizationId: string | null,
  ) {
    super();
  }
}
