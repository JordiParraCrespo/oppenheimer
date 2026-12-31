import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { TaskId } from '@oppenheimer/shared';

export class FindTaskQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly taskId: TaskId;

  constructor(props: { scope: AccessScope; taskId: TaskId }) {
    super();
    this.scope = props.scope;
    this.taskId = props.taskId;
  }
}
