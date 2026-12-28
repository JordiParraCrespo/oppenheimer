import { type EntityManager, type EntityTarget, LessThan } from 'typeorm';

/** The account a send is counted against, with its workspace. */
export interface SendAccountRef {
  organizationId: string;
  accountId: string;
}

/** One send on its way out; it counts against the limit until it is recorded or released. */
export interface SendClaimRow extends SendAccountRef {
  id: string;
  createdAt: Date;
}

/** What came of claiming a send's place under a limit. */
export type SendClaim =
  | { outcome: 'claimed'; claimId: string }
  | { outcome: 'over_cap'; sentInWindow: number };

export interface SendClaimStore {
  /** The module's own claim table, holding `SendClaimRow`'s columns. */
  claims: EntityTarget<SendClaimRow>;
  /**
   * Counts the sends already recorded: one `SELECT count(*)` over
   * `$1` (organization), `$2` (account) and `$3` (the window's start).
   */
  recordedSql: string;
}

/**
 * Takes a place for a send about to go, unless what was recorded since `since`
 * and what is still under way reach `cap`. A count alone lets sends made at
 * once pass together, since each is recorded only after it went.
 *
 * Record the send and delete its claim in one transaction. A claim nobody
 * settled counts until the window passes it; the account's next claim deletes it.
 */
export async function claimSend(
  manager: EntityManager,
  { claims, recordedSql }: SendClaimStore,
  { organizationId, accountId }: SendAccountRef,
  since: Date,
  cap: number,
): Promise<SendClaim> {
  return manager.transaction(async (transaction) => {
    const { tableName } = transaction.connection.getMetadata(claims);
    // One account's claims queue here; other accounts never wait on it.
    await transaction.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
      `${tableName}:${accountId}`,
    ]);
    await transaction.delete(claims, { organizationId, accountId, createdAt: LessThan(since) });
    // One statement, so a send recorded meanwhile is counted once, as one or the other.
    const [row]: { spent: number }[] = await transaction.query(
      `SELECT ((${recordedSql})
         + (SELECT count(*) FROM "${tableName}"
             WHERE "organizationId" = $1 AND "accountId" = $2 AND "createdAt" >= $3))::int AS spent`,
      [organizationId, accountId, since],
    );
    if (row.spent >= cap) return { outcome: 'over_cap', sentInWindow: row.spent };
    const { id } = await transaction
      .getRepository<SendClaimRow>(claims)
      .save({ organizationId, accountId });
    return { outcome: 'claimed', claimId: id };
  });
}

/**
 * Whether a send may have gone: it did, or nobody answered for it in time.
 * Such a send keeps its place; any other gives it back.
 */
export function mayHaveGone(outcome: { kind: string }): boolean {
  return outcome.kind === 'sent' || outcome.kind === 'timed_out';
}
