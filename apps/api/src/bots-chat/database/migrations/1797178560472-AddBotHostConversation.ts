import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `bot_host_conversation`: the Claude Code conversation a chat continues on
 * a host (`product/design/bots/bot-homes.md`, slice 1). A bot that runs on
 * its home host keeps its chat's history in Claude Code's own conversation
 * there, so each turn resumes it by id (`--resume`, never "the latest").
 *
 * - One row per conversation and host: a bot moved to another host starts
 *   afresh there and finds its old conversation again if it moves back.
 * - Not a column on `bot_conversation`: the console chat has no row of its
 *   own there until a channel made one, and this is written by a turn
 *   while the conversation row is not.
 * - `conversationId` has no foreign key: the console chat's id is the bot's,
 *   which `FK_bot_host_conversation_bot` already covers, and a channel's
 *   conversation is erased by Clear history together with this row
 *   (`BotConversationRepository.deleteWithin`).
 * - The host's delete cascades: a removed host's conversations are gone
 *   with its folders.
 *
 * Reads: the row for (conversation, host) when a turn starts, by the primary
 * key; deletes by bot, through `IDX_bot_host_conversation_bot`.
 */
export class AddBotHostConversation1797178560472 implements MigrationInterface {
  name = 'AddBotHostConversation1797178560472';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "bot_host_conversation" (
        "organizationId" uuid NOT NULL,
        "botId" uuid NOT NULL,
        "conversationId" uuid NOT NULL,
        "hostId" uuid NOT NULL,
        "claudeConversationId" uuid NOT NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_bot_host_conversation" PRIMARY KEY ("organizationId", "conversationId", "hostId"),
        CONSTRAINT "FK_bot_host_conversation_bot" FOREIGN KEY ("organizationId", "botId")
          REFERENCES "bot"("organizationId", "id") ON DELETE CASCADE,
        CONSTRAINT "FK_bot_host_conversation_host" FOREIGN KEY ("hostId")
          REFERENCES "host"("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_bot_host_conversation_bot" ON "bot_host_conversation" ("organizationId", "botId")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_bot_host_conversation_host" ON "bot_host_conversation" ("hostId")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "bot_host_conversation"`);
  }
}
