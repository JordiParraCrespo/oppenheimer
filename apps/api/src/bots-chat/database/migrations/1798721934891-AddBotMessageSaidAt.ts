import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * When a steered message was said. Taking a steer into the running turn moves
 * its `createdAt`, which is its place in the chat, so without this what you said
 * before a goal would read as said after it. Null for a message never moved,
 * whose `createdAt` is when it was said, and for one moved before this column,
 * whose time is not known: nothing to fill in. Read
 * with the rest of a turn's messages, never searched (no index).
 *
 * `down()` drops the column.
 */
export class AddBotMessageSaidAt1798721934891 implements MigrationInterface {
  name = 'AddBotMessageSaidAt1798721934891';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "bot_message" ADD "saidAt" TIMESTAMP WITH TIME ZONE`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "bot_message" DROP COLUMN "saidAt"`);
  }
}
