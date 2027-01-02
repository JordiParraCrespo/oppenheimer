import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';
import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Persistence model for the Better Auth `teamMember` table — a user's
 * membership of a team (workspace). Owned by Better Auth.
 */
@Entity('teamMember')
@Index(['teamId'])
@Index(['userId'])
export class TeamMemberOrmEntity {
  @PrimaryColumn({ type: 'uuid' })
  id!: string;

  @Column({ type: 'uuid' })
  teamId!: string;

  @Column({ type: 'uuid' })
  userId!: UserId;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;
}
