/**
 * The bots' tools as Settings → Permissions offers them, for a reader outside
 * this module (Analytics' Bots tab).
 */
export interface BotToolCatalog {
  /**
   * The names of the tools a person can set to Allow: every tool listed, less
   * the ones decided call by call (`perCallOnly`, `BOTS_030`). A tool not in
   * the catalog any more cannot be set either.
   */
  allowable(): ReadonlySet<string>;
}
