import type { BotId } from '@oppenheimer/shared';

/**
 * Where a bot's home is kept off its host: the git bundle of its history its
 * home host last sent, one per bot, in the deployment's storage, with its
 * SHA-256. A home that moves to another host is laid out from it there, and
 * a host that already has the bundle is told so by its digest.
 */
export interface BotHomeBundlesPort {
  keep(botId: BotId, bundle: Buffer): Promise<void>;
  /** The kept bundle's SHA-256 (hex), or `undefined` when none was ever sent. */
  digest(botId: BotId): Promise<string | undefined>;
  /** The kept bundle, or `undefined` when none was ever sent. */
  find(botId: BotId): Promise<Buffer | undefined>;
}
