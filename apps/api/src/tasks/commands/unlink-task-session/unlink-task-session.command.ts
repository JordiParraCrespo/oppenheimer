import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { SessionId, TaskId } from '@oppenheimer/shared';
import type { PlanActor } from '../../domain/plan-change.types';

export class UnlinkTaskSessionCommand extends CommandBase {
  readonly scope: AccessScope;
  /** Who is acting: the caller, or an agent for them. */
  readonly actor: PlanActor;
  readonly taskId: TaskId;
  readonly sessionId: SessionId;

  constructor(props: CommandProps<UnlinkTaskSessionCommand>) {
    super(props);
    this.scope = props.scope;
    this.actor = props.actor;
    this.taskId = props.taskId;
    this.sessionId = props.sessionId;
  }
}
