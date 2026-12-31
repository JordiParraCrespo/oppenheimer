import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { AttentionBucketDto, SessionId } from '@oppenheimer/shared';

/** One drawing of a session's pane, its time per hour so far, from the caller's console. */
export class RecordSessionAttentionCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly sessionId: SessionId;
  readonly spanId: string;
  readonly buckets: AttentionBucketDto[];

  constructor(props: CommandProps<RecordSessionAttentionCommand>) {
    super(props);
    this.scope = props.scope;
    this.sessionId = props.sessionId;
    this.spanId = props.spanId;
    this.buckets = props.buckets;
  }
}
