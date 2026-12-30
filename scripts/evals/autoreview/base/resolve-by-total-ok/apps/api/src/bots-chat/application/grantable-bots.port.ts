export const GRANTABLE_BOTS = Symbol('GRANTABLE_BOTS');

export interface GrantableBot {
  id: string;
  name: string;
}

/** The bots a person owns, as the chat grant tools read them. */
export interface GrantableBotsPort {
  /** One page of the owner's bots, oldest first; `limit` is at most 100. */
  listOwned(
    ownerId: string,
    page: { limit: number; cursor?: string },
  ): Promise<{ items: GrantableBot[]; nextCursor: string | null }>;
  /** The owner's bot with this id, or null. */
  findOwnedById(ownerId: string, id: string): Promise<GrantableBot | null>;
  /** The owner's bots named exactly `name` (case-insensitive), up to `limit`, and how many there are in all. */
  findOwnedByName(
    ownerId: string,
    name: string,
    limit: number,
  ): Promise<{ items: GrantableBot[]; total: number }>;
}
