import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { PERSON_ABOUT_MAX } from '@oppenheimer/shared';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * What a person wrote about themselves for their bots, one row per member of
 * a workspace: in the system prompt of every bot they made there.
 */
@Entity('person_memory')
@Index('IDX_person_memory_user', ['userId'])
@Check('CHK_person_memory_about', `char_length("about") <= ${PERSON_ABOUT_MAX}`)
export class PersonMemoryOrmEntity {
  @PrimaryColumn({ type: 'uuid' })
  organizationId!: OrganizationId;

  @PrimaryColumn({ type: 'uuid' })
  userId!: UserId;

  @Column({ type: 'text', default: '' })
  about!: string;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
