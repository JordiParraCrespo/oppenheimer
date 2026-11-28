import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The owner's WhatsApp number on a new phone is not the owner until they
 * confirm it (answering-on-telegram-and-whatsapp.md §7.5):
 *
 * - `ownerConfirmedAt`, when they were last confirmed, by their code or by
 *   "It's me". An owner confirmed before this column is taken as confirmed
 *   now: no runner reported a move before it, so none is missed.
 * - `ownerMovedAt`, when WhatsApp said the number moved after that: their
 *   messages are held, and nothing is sent to them, until they confirm.
 * - `ownerMovedToldAt`, when they were last told so, at most once a day.
 *
 * Read with the account's row; no index. Nullable timestamps with no default:
 * added without a rewrite, then one backfill of the confirmed owners.
 */
export class HoldMovedWhatsappOwner1795880000002 implements MigrationInterface {
  name = 'HoldMovedWhatsappOwner1795880000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE whatsapp_account
         ADD COLUMN "ownerConfirmedAt" TIMESTAMPTZ,
         ADD COLUMN "ownerMovedAt" TIMESTAMPTZ,
         ADD COLUMN "ownerMovedToldAt" TIMESTAMPTZ`,
    );
    await queryRunner.query(
      `UPDATE whatsapp_account SET "ownerConfirmedAt" = now() WHERE "ownerPhone" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE whatsapp_account
         DROP COLUMN "ownerMovedToldAt",
         DROP COLUMN "ownerMovedAt",
         DROP COLUMN "ownerConfirmedAt"`,
    );
  }
}
