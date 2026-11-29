import { QueryBase } from '@oppenheimer/backend-ddd';
import type { ArtifactEntity } from '../../domain/artifact.entity';

/** The shared page, and whether its workspace runs agents' HTML. */
export interface SharedArtifactRead {
  artifact: ArtifactEntity;
  runsHtml: boolean;
}

export class FindSharedArtifactQuery extends QueryBase {
  constructor(readonly slug: string) {
    super();
  }
}
