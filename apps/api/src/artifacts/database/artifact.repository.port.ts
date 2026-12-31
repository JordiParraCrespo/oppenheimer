import type { BotId, OrganizationId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { ArtifactEntity, ArtifactSummary } from '../domain/artifact.entity';

export interface ArtifactRepositoryPort {
  /**
   * Stores a new artifact if the workspace keeps fewer than `cap`, counted
   * under a lock per workspace so two publishes never both take the last
   * place. Whether it was stored.
   */
  insertWithin(artifact: ArtifactEntity, cap: number): Promise<boolean>;

  /**
   * Writes a revision if the artifact is still there and still the bot's
   * that revises it, closing its link as the entity left it. Whether it was:
   * a delete or the bot's own delete in between leaves nothing to revise.
   */
  revise(artifact: ArtifactEntity, botId: BotId): Promise<boolean>;

  /** One artifact of the workspace, with its content; another workspace's is not found. */
  findOne(organizationId: OrganizationId, id: string): Promise<Option<ArtifactEntity>>;

  /** The workspace's artifacts without their content, last changed first, at most `limit`. */
  findSummaries(organizationId: OrganizationId, limit: number): Promise<ArtifactSummary[]>;

  /**
   * Opens the artifact's link if it has none yet and the page is still the
   * one read. Whether this call opened it: of two shares at once one wins,
   * and a revision in between leaves the page unshared, and so does an
   * `approvalId` that ever opened a link to it, which the row keeps. Every write here stages
   * the artifact's events with it.
   */
  saveShare(artifact: ArtifactEntity, approvalId: string | null): Promise<boolean>;

  /**
   * Records `approvalId` against the link the artifact had when read, when a
   * bot's approved share got back a link that was already open: from then on
   * that approval opens no other. Whether that link is still the open one; a
   * stop in between answers false and records nothing.
   */
  saveShareApproval(artifact: ArtifactEntity, approvalId: string): Promise<boolean>;

  /** Closes the artifact's link. Whether the artifact is still there. */
  saveUnshare(artifact: ArtifactEntity): Promise<boolean>;

  /** The shared artifact at a public address, in whichever workspace; none when not shared. */
  findByShareSlug(slug: string): Promise<Option<ArtifactEntity>>;

  /** Deletes the artifact. Whether it was still there. */
  delete(artifact: ArtifactEntity): Promise<boolean>;

  /**
   * How many artifacts made from the local midnight that starts `from` to the
   * one after `to`, in `timeZone`, the workspace still keeps: a deleted one
   * leaves no row to count.
   */
  countMade(
    organizationId: OrganizationId,
    range: { from: string; to: string; timeZone: string },
  ): Promise<number>;
}

/** What another module may read of the artifacts: a count, never a page. */
export type ArtifactCountReader = Pick<ArtifactRepositoryPort, 'countMade'>;
