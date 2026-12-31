import type { HostId, UserId } from '@oppenheimer/shared';

/**
 * Sends the account's "Show sessions in the Claude app" to its hosts over
 * the link (`host.settings.set`'s remoteControl), so each runner starts its
 * Claude Code sessions with Remote Control or without. Best effort: a host
 * that is offline, too old or whose `claude` cannot take the flag is logged
 * and skipped, and is sent it again at its next hello.
 */
export interface HostRemoteControlPort {
  /** At a host's hello: what its owner's switch says now. */
  sendToHost(hostId: HostId): Promise<void>;
  /**
   * When the owner changed the switch: what it says now, re-read here, to
   * every one of their paired hosts online. Never the value the change
   * carried: a delivery retried after a later change would put the old one
   * back.
   */
  sendToOwner(ownerUserId: UserId): Promise<void>;
}
