import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import { Check, Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * Bots' Google Places calls in one billing month, for one SKU, in one
 * workspace (`1795956948220-AddPlacesUsage`): the count kept under Google's
 * free calls. Written only by the reservation's upsert.
 */
@Entity('places_usage')
@Check(
  'CHK_places_usage_sku',
  `"sku" IN ('text_search_pro', 'place_details_pro', 'place_details_enterprise')`,
)
@Check('CHK_places_usage_calls', `"calls" >= 0`)
export class PlacesUsageOrmEntity {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_places_usage' })
  organizationId!: string;

  @PrimaryColumn({ type: 'date', primaryKeyConstraintName: 'PK_places_usage' })
  month!: string;

  @PrimaryColumn({ type: 'varchar', length: 32, primaryKeyConstraintName: 'PK_places_usage' })
  sku!: string;

  @Column({ type: 'integer', default: 0 })
  calls!: number;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
