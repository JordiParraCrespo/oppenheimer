import { QueryBase } from '@oppenheimer/backend-ddd';
import type { BotId, HostId } from '@oppenheimer/shared';

/**
 * The bundle kept of a bot's home, asked by the host it is to run on, with
 * the digest of the bundle that host already has, if any.
 */
export class FindBotHomeQuery extends QueryBase {
  readonly hostId: HostId;
  readonly botId: BotId;
  readonly known: string | undefined;

  constructor(props: { hostId: HostId; botId: BotId; known?: string }) {
    super();
    this.hostId = props.hostId;
    this.botId = props.botId;
    this.known = props.known;
  }
}

/** None kept; the one the host has; or another, with its digest. */
export type FoundBotHome =
  | { kind: 'none' }
  | { kind: 'unchanged' }
  | { kind: 'bundle'; bundle: Buffer; digest: string | undefined };
