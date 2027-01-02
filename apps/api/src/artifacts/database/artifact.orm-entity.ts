import { sqlList, TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import { ARTIFACT_CONTENT_MAX, ARTIFACT_FORMATS, ARTIFACT_TITLE_MAX } from '@oppenheimer/shared';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** A page a bot kept in its workspace (`1795953578110-AddArtifacts`). */
@Entity('artifact')
@Index('IDX_artifact_org_updated', ['organizationId', 'updatedAt', 'id'])
@Index('IDX_artifact_bot', ['organizationId', 'botId'], { where: '"botId" IS NOT NULL' })
@Check('CHK_artifact_format', `"format" IN (${sqlList(ARTIFACT_FORMATS)})`)
@Check('CHK_artifact_title', `char_length(btrim("title")) BETWEEN 1 AND ${ARTIFACT_TITLE_MAX}`)
@Check('CHK_artifact_share', `("shareSlug" IS NULL) = ("sharedAt" IS NULL)`)
@Index('UQ_artifact_share_slug', ['shareSlug'], { unique: true, where: '"shareSlug" IS NOT NULL' })
@Check('CHK_artifact_content', `char_length("content") BETWEEN 1 AND ${ARTIFACT_CONTENT_MAX}`)
export class ArtifactOrmEntity {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_artifact' })
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  /** The bot that published it; null once that bot is deleted. */
  @Column({ type: 'uuid', nullable: true })
  botId!: BotId | null;

  @Column({ type: 'varchar', length: ARTIFACT_TITLE_MAX })
  title!: string;

  @Column({ type: 'varchar', length: 16 })
  format!: string;

  @Column({ type: 'text' })
  content!: string;

  /** The address of its public link, `/a/<slug>`; null while it is not shared. */
  @Column({ type: 'varchar', length: 22, nullable: true })
  shareSlug!: string | null;

  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  sharedAt!: Date | null;

  /**
   * Every bot approval whose share opened a link to the page, kept when the
   * link is stopped, so none of them run again opens another. No foreign
   * key: an approval may be pruned, and its id still names a share that
   * happened.
   */
  @Column({ type: 'uuid', array: true, default: () => "'{}'" })
  shareApprovalIds!: string[];

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  /** When it was last published or revised: the list's order. */
  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
