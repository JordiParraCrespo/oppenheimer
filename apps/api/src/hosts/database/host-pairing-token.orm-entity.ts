import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { HostId, UserId } from '@oppenheimer/shared';
import { Column, CreateDateColumn, Entity, Index, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * `host_pairing_token`: why a registration token is a row is on
 * `HostPairingTokenEntity`.
 *
 * Only the digest of the secret is stored. `tokenHash` is unique and is the
 * lookup key of the one statement that spends a token.
 */
@Entity('host_pairing_token')
@Index(['ownerUserId'])
// Backs FK_host_pairing_token_host.
@Index('IDX_host_pairing_token_redeemed_host', ['redeemedHostId'], {
  where: '"redeemedHostId" IS NOT NULL',
})
export class HostPairingTokenOrmEntity {
  @PrimaryColumn({ type: 'uuid' })
  id!: string;

  /**
   * The person the token belongs to — the same column name the host it redeems
   * into carries, because it is the same person and the same scope rule.
   */
  @Column({ type: 'uuid' })
  ownerUserId!: UserId;

  /** The name the host adopts when it registers with this token. */
  @Column({ type: 'varchar', length: 80 })
  intendedName!: string;

  /** Non-secret display prefix, e.g. `opr_reg_a1b2c3`. */
  @Column({ type: 'varchar', length: 32 })
  prefix!: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 64 })
  tokenHash!: string;

  /**
   * The source IP the owner is shown is two columns, not one: where the token
   * was minted and where it was spent are different facts, and a mismatch is the
   * interesting one. `inet` rather than text so Postgres validates them.
   */
  @Column({ type: 'inet', nullable: true })
  createdFromIp!: string | null;

  @Column({ type: 'inet', nullable: true })
  redeemedFromIp!: string | null;

  @Column({ type: TIMESTAMP_COLUMN_TYPE })
  expiresAt!: Date;

  /**
   * Whether the owner's email was verified at the mint; the host it pairs
   * inherits it. A password reset revokes the unspent ones that say `false`.
   */
  @Column({ type: 'boolean', default: false })
  issuedVerified!: boolean;

  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  revokedAt!: Date | null;

  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  redeemedAt!: Date | null;

  /** The host this token created, written in the same transaction as the burn. */
  @Column({ type: 'uuid', nullable: true })
  redeemedHostId!: HostId | null;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
