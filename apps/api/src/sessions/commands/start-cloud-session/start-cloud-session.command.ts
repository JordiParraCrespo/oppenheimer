import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId, StartCloudSessionDto, UserId } from '@oppenheimer/shared';
import type { SessionOrigin } from '../../domain/transcript/session-turn.policy';

export class StartCloudSessionCommand extends CommandBase {
  readonly scope: AccessScope;
  /** Whose session it is, and whose key at the vendor its agent runs on. */
  readonly userId: UserId;
  readonly input: StartCloudSessionDto;
  /** The caller's `Idempotency-Key` header, so a retry returns this session. */
  readonly idempotencyKey: string | null;
  readonly origin: SessionOrigin;
  /** The bot that asked, when origin is `bot`: the routines read it back (`ownSessionGuard`). */
  readonly botId?: BotId;
  /**
   * Record the agent an earlier request under this key started, and start
   * none: `SESSIONS_001` when the vendor has no such agent.
   */
  readonly recoverOnly?: boolean;

  constructor(props: CommandProps<StartCloudSessionCommand>) {
    super(props);
    this.scope = props.scope;
    this.userId = props.userId;
    this.input = props.input;
    this.idempotencyKey = props.idempotencyKey;
    this.origin = props.origin;
    this.botId = props.botId;
    this.recoverOnly = props.recoverOnly;
  }
}
