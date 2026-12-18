/**
 * Where a bot's home is kept off its host: the git bundle of its history its
 * home host last sent, one per bot, in the deployment's storage. A home that
 * moves to another host is laid out from it there.
 */
export interface BotHomeBundlesPort {
  keep(botId: string, bundle: Buffer): Promise<void>;
  /** The kept bundle, or `undefined` when none was ever sent. */
  find(botId: string): Promise<Buffer | undefined>;
}
