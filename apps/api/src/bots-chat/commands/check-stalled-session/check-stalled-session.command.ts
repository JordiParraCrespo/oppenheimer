import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { LookState } from '../../domain/bot-subscription.policy';

/**
 * Check, a few minutes after a bot handed a session a task, that the task got
 * going; dispatched by the `bot-stall-checks`
 * worker for the subscription and the task it followed.
 */
export class CheckStalledSessionCommand extends CommandBase {
  readonly subscriptionId: string;
  /** The task checked: the one the bot handed off. */
  readonly turn: number;
  /** Which check of the task, from 1: the first is the stall check, the rest look at progress. */
  readonly check: number;
  /** A look a bot asked for with `check_in_minutes`, queued before it was cut: it looks once. */
  readonly asked: boolean;
  /** What the looks before this one saw; null on a check queued before they carried it. */
  readonly look: LookState | null;

  constructor(props: CommandProps<CheckStalledSessionCommand>) {
    super(props);
    this.subscriptionId = props.subscriptionId;
    this.turn = props.turn;
    this.check = props.check;
    this.asked = props.asked;
    this.look = props.look;
  }
}
