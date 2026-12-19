import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** A paid plan the workspace keeps; its renewals are computed from `startedOn`. */
@Entity('subscription')
@Index('IDX_subscription_organization', ['organizationId', 'startedOn'])
@Index('IDX_subscription_created_by', ['createdByUserId'], {
  where: '"createdByUserId" IS NOT NULL',
})
@Check('CHK_subscription_cycle', `"cycle" IN ('monthly', 'yearly')`)
@Check('CHK_subscription_price', `"priceCents" >= 0`)
@Check('CHK_subscription_currency', `"currency" ~ '^[A-Z]{3}$'`)
@Check('CHK_subscription_dates', `"endsOn" IS NULL OR "endsOn" >= "startedOn"`)
export class SubscriptionOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: string;

  @Column({ type: 'varchar', length: 80 })
  name!: string;

  @Column({ type: 'integer' })
  priceCents!: number;

  @Column({ type: 'char', length: 3 })
  currency!: string;

  @Column({ type: 'varchar', length: 16 })
  cycle!: string;

  @Column({ type: 'date' })
  startedOn!: string;

  @Column({ type: 'date', nullable: true })
  endsOn!: string | null;

  @Column({ type: 'uuid', nullable: true })
  createdByUserId!: string | null;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
