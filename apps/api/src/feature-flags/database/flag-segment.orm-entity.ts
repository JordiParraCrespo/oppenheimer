import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import {
  FLAG_DESCRIPTION_MAX,
  FLAG_KEY_MAX,
  FLAG_SEGMENT_NAME_MAX,
  type FlagCondition,
} from '@oppenheimer/shared/feature-flags';
import { Column, CreateDateColumn, Entity, PrimaryColumn, Unique, UpdateDateColumn } from 'typeorm';

@Entity('feature_flag_segment')
@Unique('UQ_feature_flag_segment_key', ['key'])
export class FlagSegmentOrmEntity {
  @PrimaryColumn({ type: 'uuid' })
  id!: string;

  @Column({ type: 'varchar', length: FLAG_KEY_MAX })
  key!: string;

  @Column({ type: 'varchar', length: FLAG_SEGMENT_NAME_MAX })
  name!: string;

  @Column({ type: 'varchar', length: FLAG_DESCRIPTION_MAX, nullable: true })
  description!: string | null;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  conditions!: FlagCondition[];

  @Column({ type: 'uuid', nullable: true })
  updatedBy!: string | null;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
