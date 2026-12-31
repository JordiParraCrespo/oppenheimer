import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId, CreateSessionDto, UserId } from '@oppenheimer/shared';
import type { SessionOrigin } from '../../domain/transcript/session-turn.policy';
import type { SessionChild } from '../../domain/work-session.entity';

export class CreateSessionCommand extends CommandBase {
  readonly scope: AccessScope;
  /** Whose session it is. A host is a person's, and so is the work put on it. */
  readonly userId: UserId;
  readonly input: CreateSessionDto;
  /** The caller's `Idempotency-Key` header, stored on the row so a retry returns this session. */
  readonly idempotencyKey: string | null;
  /**
   * Who asked for it: a person at the console, or an automation's run, which
   * dispatches this same command as the automation's owner. Required, so no
   * caller can forget it and mint a session the runs list cannot join back.
   */
  readonly origin: SessionOrigin;
  /** The bot that asked, when origin is `bot`: the routines read it back (`ownSessionGuard`). */
  readonly botId?: BotId;
  /**
   * The session whose agent asked for this one (`session.spawn`), never a
   * person's request: the HTTP body has no such field.
   */
  readonly child?: SessionChild;
  /**
   * A child's one checkout is cut from this commit, its parent's HEAD on the
   * same host, instead of its base's tip. Only with `child`.
   */
  readonly startCommit?: string;

  constructor(props: CommandProps<CreateSessionCommand>) {
    super(props);
    this.scope = props.scope;
    this.userId = props.userId;
    this.input = props.input;
    this.idempotencyKey = props.idempotencyKey;
    this.origin = props.origin;
    this.botId = props.botId;
    this.child = props.child;
    this.startCommit = props.startCommit;
  }
}
