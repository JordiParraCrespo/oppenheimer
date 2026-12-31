import type { BotId, OrganizationId, Scope } from '@oppenheimer/shared';

/**
 * A look staged before follow-ups were rows, as its job carries it: the
 * chain and step, what it is about, and what the turn that set it acted
 * with, so the look's turn reaches no further than that turn did. No new
 * one is staged (`check_back` keeps a follow-up row now); the worker still
 * wakes the bot for those already queued.
 */
export interface CheckBack {
  botId: BotId;
  organizationId: OrganizationId;
  /** The turn whose `check_back` call set this look. */
  originTurnId: string;
  chainId: string;
  /** Which look of the chain, from 0. */
  step: number;
  /** When the chain's first look was set. */
  chainStartedAt: Date;
  about: string;
  /** When the look is due. */
  at: Date;
  /** The scopes of the credential the setting turn was sent with; null for a browser session. */
  credentialScopes: readonly Scope[] | null;
  /** The setting turn's IANA zone. */
  timeZone: string;
}
