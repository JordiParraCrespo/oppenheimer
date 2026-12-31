import type { UserId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';

/**
 * The account's "Show sessions in the Claude app" switch, for a module that
 * acts on it and needs no other setting. The switch is changed by this
 * module's own command.
 */
export interface ClaudeRemoteControlLookupPort {
  /** The switch as saved now; `None` for an account that never saved its settings. */
  findClaudeRemoteControl(userId: UserId): Promise<Option<boolean>>;
}
