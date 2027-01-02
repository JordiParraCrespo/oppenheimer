import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { ProjectId } from '@oppenheimer/shared';

export class FindProjectQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly projectId: ProjectId;

  constructor(props: { scope: AccessScope; projectId: ProjectId }) {
    super();
    this.scope = props.scope;
    this.projectId = props.projectId;
  }
}
