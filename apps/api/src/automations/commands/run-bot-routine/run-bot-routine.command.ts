import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId } from '@oppenheimer/shared';

/** Run now, from a bot's Routines tab or its own tool: one run of that bot's routine. */
export class RunBotRoutineCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly botId: BotId;
  readonly routineId: string;
  /** The caller's `Idempotency-Key`: a retried Run now is the same run. */
  readonly idempotencyKey: string | null;

  constructor(props: CommandProps<RunBotRoutineCommand>) {
    super(props);
    this.scope = props.scope;
    this.botId = props.botId;
    this.routineId = props.routineId;
    this.idempotencyKey = props.idempotencyKey;
  }
}
