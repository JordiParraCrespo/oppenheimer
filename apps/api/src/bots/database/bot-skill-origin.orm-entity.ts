import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { BotSkillFinding } from '@oppenheimer/shared';
import { Check, Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * Where an installed skill came from: one row per installed skill, keyed by
 * it. Its kind-specific columns are read only by `BotSkillOriginMapper`,
 * which turns them into one typed locator per kind.
 */
@Entity('bot_skill_origin')
@Check('CHK_bot_skill_origin_kind', `"kind" IN ('github', 'clawhub', 'upload')`)
@Check(
  'CHK_bot_skill_origin_found_via',
  `"foundVia" IS NULL OR ("kind" = 'github' AND "foundVia" = 'skills.sh')`,
)
@Check('CHK_bot_skill_origin_trust', `"trust" IN ('trusted', 'community')`)
@Check('CHK_bot_skill_origin_verdict', `"verdict" IN ('safe', 'caution', 'dangerous')`)
@Check('CHK_bot_skill_origin_trust_source', `"kind" = 'github' OR "trust" = 'community'`)
export class BotSkillOriginOrmEntity {
  @PrimaryColumn({ type: 'uuid' })
  organizationId!: string;

  @PrimaryColumn({ type: 'uuid' })
  skillId!: string;

  @Column({ type: 'varchar', length: 8 })
  kind!: string;

  @Column({ type: 'varchar', length: 16, nullable: true })
  foundVia!: string | null;

  @Column({ type: 'varchar', length: 2048, nullable: true })
  sourceUrl!: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  repository!: string | null;

  @Column({ type: 'varchar', length: 1024, nullable: true })
  path!: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  ref!: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  package!: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  version!: string | null;

  @Column({ type: 'varchar', length: 80 })
  revision!: string;

  @Column({ type: 'varchar', length: 80 })
  contentHash!: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  fileName!: string | null;

  @Column({ type: 'varchar', length: 12 })
  trust!: string;

  @Column({ type: 'varchar', length: 12 })
  verdict!: string;

  @Column({ type: 'jsonb', default: () => `'[]'` })
  findings!: BotSkillFinding[];

  @Column({ type: 'text', nullable: true })
  acceptedById!: string | null;

  @Column({ type: 'text' })
  installedById!: string;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;

  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  checkedAt!: Date | null;

  @Column({ type: 'varchar', length: 80, nullable: true })
  latestRevision!: string | null;
}
