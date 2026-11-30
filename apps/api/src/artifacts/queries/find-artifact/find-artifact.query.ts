import { QueryBase } from '@oppenheimer/backend-ddd';

export class FindArtifactQuery extends QueryBase {
  constructor(
    /** The request's workspace; null when it acts in none. */
    readonly organizationId: string | null,
    readonly artifactId: string,
  ) {
    super();
  }
}
