import { QueryBase } from '@oppenheimer/backend-ddd';
import type { ResourceScope } from '@oppenheimer/shared';
import type { SessionShareViewer } from '../../domain/session-share.entity';

export class FindSharedSessionQuery extends QueryBase {
  readonly slug: string;
  readonly viewer: SessionShareViewer | null;
  /** What the credential they came with is pinned to; undefined for a browser session. */
  readonly resourceScope: ResourceScope | undefined;

  constructor(props: {
    slug: string;
    viewer: SessionShareViewer | null;
    resourceScope: ResourceScope | undefined;
  }) {
    super();
    this.slug = props.slug;
    this.viewer = props.viewer;
    this.resourceScope = props.resourceScope;
  }
}
