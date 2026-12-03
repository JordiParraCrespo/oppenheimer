import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Group chats: the owner and several of their bots in one room
 * (`product/design/bots/group-chats.md`).
 *
 * - `bot_group_chat`: the room, a name and the person who made it, in the
 *   workspace. The sidebar lists the person's own rooms, the latest line
 *   first (`IDX_bot_group_chat_recent`); `"lastLineAt"` starts as when it was
 *   made, so a room with no line yet sorts by that, and the index gives the
 *   order with no sort.
 * - `bot_group_chat_member`: who is in it, in the order they answer. One row
 *   per bot and room (`PK_bot_group_chat_member`); a bot deleted leaves its
 *   rooms (`FK_bot_group_chat_member_bot` cascades, served by
 *   `IDX_bot_group_chat_member_bot`).
 * - `bot_group_chat_line`: what the room shows, the owner's words and each
 *   bot's answer, append-only (no `updatedAt`). A bot's line keeps its words
 *   when the bot is deleted (`"authorBotId"` set null) and names the turn
 *   that wrote it (no foreign key: a correlation id, the turn may be cleared
 *   with the bot's history). `"mentions"` holds the bot ids a line named, read
 *   whole. `"credentialScopes"` is what the credential that wrote a line of
 *   the person's may do (null for a browser session): the turns the line
 *   owes run within it, as a message's turn does. Read newest first by
 *   room (`IDX_bot_group_chat_line_room`), and since a time for a bot's next
 *   turn. It grows with the room and goes with
 *   it; a retention plan is the room's delete for now.
 * - `bot_conversation` gains the `group` kind: each member's conversation in
 *   the room, one per bot and room (`UQ_bot_conversation_group_chat`), its
 *   turns and their messages, deleted with the room. The channel check holds
 *   as it is: `"chatId"` is the room's id and the conversation starts at 0.
 * - `bot_turn."origin"` gains `group_chat`.
 *
 * Every reference into a tenant row is composite on `("organizationId", id)`.
 */
export class AddBotGroupChats1796307399798 implements MigrationInterface {
  name = 'AddBotGroupChats1796307399798';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE bot_group_chat (
        id uuid NOT NULL DEFAULT gen_random_uuid(),
        "organizationId" uuid NOT NULL,
        name varchar(60) NOT NULL,
        "createdByUserId" uuid NOT NULL,
        "lastLineAt" timestamptz NOT NULL DEFAULT now(),
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_bot_group_chat" PRIMARY KEY (id),
        CONSTRAINT "UQ_bot_group_chat_organization_id" UNIQUE ("organizationId", id),
        CONSTRAINT "CHK_bot_group_chat_name" CHECK (char_length(btrim(name)) > 0)
      )`,
    );
    // The sidebar's list: a workspace's rooms, the latest line first.
    await queryRunner.query(
      `CREATE INDEX "IDX_bot_group_chat_recent" ON bot_group_chat USING btree ("organizationId", "createdByUserId", "lastLineAt", id)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_bot_group_chat_created_by" ON bot_group_chat USING btree ("createdByUserId")`,
    );
    await queryRunner.query(
      `CREATE TABLE bot_group_chat_member (
        "organizationId" uuid NOT NULL,
        "groupChatId" uuid NOT NULL,
        "botId" uuid NOT NULL,
        position integer NOT NULL DEFAULT 0,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_bot_group_chat_member" PRIMARY KEY ("groupChatId", "botId"),
        CONSTRAINT "CHK_bot_group_chat_member_position" CHECK (position >= 0)
      )`,
    );
    // The rooms a bot is in, and the bot's delete.
    await queryRunner.query(
      `CREATE INDEX "IDX_bot_group_chat_member_bot" ON bot_group_chat_member USING btree ("organizationId", "botId")`,
    );
    // The room's members, by room (the composite foreign key's columns).
    await queryRunner.query(
      `CREATE INDEX "IDX_bot_group_chat_member_room" ON bot_group_chat_member USING btree ("organizationId", "groupChatId", position)`,
    );
    await queryRunner.query(
      `CREATE TABLE bot_group_chat_line (
        id uuid NOT NULL DEFAULT gen_random_uuid(),
        "organizationId" uuid NOT NULL,
        "groupChatId" uuid NOT NULL,
        author varchar(8) NOT NULL,
        kind varchar(16) NOT NULL DEFAULT 'message',
        "authorBotId" uuid,
        "authorUserId" uuid,
        content text NOT NULL,
        mentions jsonb NOT NULL DEFAULT '[]',
        "turnId" uuid,
        "credentialScopes" jsonb,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_bot_group_chat_line" PRIMARY KEY (id),
        CONSTRAINT "CHK_bot_group_chat_line_author" CHECK (author IN ('owner', 'bot')),
        CONSTRAINT "CHK_bot_group_chat_line_kind" CHECK (kind IN ('message', 'failure')),
        CONSTRAINT "CHK_bot_group_chat_line_owner" CHECK (author = 'bot' OR (kind = 'message' AND "authorBotId" IS NULL)),
        CONSTRAINT "CHK_bot_group_chat_line_content" CHECK (char_length(content) > 0)
      )`,
    );
    // A room's lines, newest first, and since a time.
    await queryRunner.query(
      `CREATE INDEX "IDX_bot_group_chat_line_room" ON bot_group_chat_line USING btree ("organizationId", "groupChatId", "createdAt", id)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_bot_group_chat_line_author_bot" ON bot_group_chat_line USING btree ("organizationId", "authorBotId") WHERE "authorBotId" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_bot_group_chat_line_author_user" ON bot_group_chat_line USING btree ("authorUserId") WHERE "authorUserId" IS NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE bot_conversation DROP CONSTRAINT "CHK_bot_conversation_kind"`,
    );
    await queryRunner.query(
      `ALTER TABLE bot_conversation ADD CONSTRAINT "CHK_bot_conversation_kind" CHECK (kind IN ('console', 'telegram', 'whatsapp', 'slack', 'group'))`,
    );
    await queryRunner.query(`ALTER TABLE bot_conversation ADD "groupChatId" uuid`);
    await queryRunner.query(
      `ALTER TABLE bot_conversation ADD CONSTRAINT "CHK_bot_conversation_group" CHECK ((kind = 'group') = ("groupChatId" IS NOT NULL))`,
    );
    // A member's one conversation in the room; also the room's delete.
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_bot_conversation_group_chat" ON bot_conversation USING btree ("organizationId", "groupChatId", "botId") WHERE "groupChatId" IS NOT NULL`,
    );
    await queryRunner.query(`ALTER TABLE bot_turn DROP CONSTRAINT "CHK_bot_turn_origin"`);
    await queryRunner.query(
      `ALTER TABLE bot_turn ADD CONSTRAINT "CHK_bot_turn_origin" CHECK ("origin" IN ('message', 'approval', 'question', 'routine', 'subscription', 'goal', 'loop', 'telegram', 'whatsapp', 'slack', 'github', 'check_back', 'group_chat')) NOT VALID`,
    );
    await queryRunner.query(`ALTER TABLE bot_turn VALIDATE CONSTRAINT "CHK_bot_turn_origin"`);
    for (const statement of FOREIGN_KEYS) await queryRunner.query(statement);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const [table, constraint] of [
      ['bot_conversation', 'FK_bot_conversation_group_chat'],
      ['bot_group_chat_line', 'FK_bot_group_chat_line_author_user'],
      ['bot_group_chat_line', 'FK_bot_group_chat_line_author_bot'],
      ['bot_group_chat_line', 'FK_bot_group_chat_line_room'],
      ['bot_group_chat_member', 'FK_bot_group_chat_member_bot'],
      ['bot_group_chat_member', 'FK_bot_group_chat_member_room'],
      ['bot_group_chat', 'FK_bot_group_chat_created_by'],
      ['bot_group_chat', 'FK_bot_group_chat_organization'],
    ]) {
      await queryRunner.query(`ALTER TABLE ${table} DROP CONSTRAINT "${constraint}"`);
    }
    // A room's conversations, their turns and messages with them
    // (FK_bot_turn_conversation, FK_bot_message_conversation).
    await queryRunner.query(`DELETE FROM bot_conversation WHERE kind = 'group'`);
    await queryRunner.query(`DELETE FROM bot_turn WHERE "origin" = 'group_chat'`);
    await queryRunner.query(`ALTER TABLE bot_turn DROP CONSTRAINT "CHK_bot_turn_origin"`);
    await queryRunner.query(
      `ALTER TABLE bot_turn ADD CONSTRAINT "CHK_bot_turn_origin" CHECK ("origin" IN ('message', 'approval', 'question', 'routine', 'subscription', 'goal', 'loop', 'telegram', 'whatsapp', 'slack', 'github', 'check_back')) NOT VALID`,
    );
    await queryRunner.query(`ALTER TABLE bot_turn VALIDATE CONSTRAINT "CHK_bot_turn_origin"`);
    await queryRunner.query(`DROP INDEX "UQ_bot_conversation_group_chat"`);
    await queryRunner.query(
      `ALTER TABLE bot_conversation DROP CONSTRAINT "CHK_bot_conversation_group"`,
    );
    await queryRunner.query(`ALTER TABLE bot_conversation DROP COLUMN "groupChatId"`);
    await queryRunner.query(
      `ALTER TABLE bot_conversation DROP CONSTRAINT "CHK_bot_conversation_kind"`,
    );
    await queryRunner.query(
      `ALTER TABLE bot_conversation ADD CONSTRAINT "CHK_bot_conversation_kind" CHECK (kind IN ('console', 'telegram', 'whatsapp', 'slack'))`,
    );
    await queryRunner.query(`DROP TABLE bot_group_chat_line`);
    await queryRunner.query(`DROP TABLE bot_group_chat_member`);
    await queryRunner.query(`DROP TABLE bot_group_chat`);
  }
}

const FOREIGN_KEYS = [
  `ALTER TABLE bot_group_chat ADD CONSTRAINT "FK_bot_group_chat_organization" FOREIGN KEY ("organizationId") REFERENCES organization(id) ON DELETE CASCADE`,
  `ALTER TABLE bot_group_chat ADD CONSTRAINT "FK_bot_group_chat_created_by" FOREIGN KEY ("createdByUserId") REFERENCES "user"(id) ON DELETE CASCADE`,
  `ALTER TABLE bot_group_chat_member ADD CONSTRAINT "FK_bot_group_chat_member_room" FOREIGN KEY ("organizationId", "groupChatId") REFERENCES bot_group_chat("organizationId", id) ON DELETE CASCADE`,
  `ALTER TABLE bot_group_chat_member ADD CONSTRAINT "FK_bot_group_chat_member_bot" FOREIGN KEY ("organizationId", "botId") REFERENCES bot("organizationId", id) ON DELETE CASCADE`,
  `ALTER TABLE bot_group_chat_line ADD CONSTRAINT "FK_bot_group_chat_line_room" FOREIGN KEY ("organizationId", "groupChatId") REFERENCES bot_group_chat("organizationId", id) ON DELETE CASCADE`,
  `ALTER TABLE bot_group_chat_line ADD CONSTRAINT "FK_bot_group_chat_line_author_bot" FOREIGN KEY ("organizationId", "authorBotId") REFERENCES bot("organizationId", id) ON DELETE SET NULL ("authorBotId")`,
  `ALTER TABLE bot_group_chat_line ADD CONSTRAINT "FK_bot_group_chat_line_author_user" FOREIGN KEY ("authorUserId") REFERENCES "user"(id) ON DELETE SET NULL`,
  `ALTER TABLE bot_conversation ADD CONSTRAINT "FK_bot_conversation_group_chat" FOREIGN KEY ("organizationId", "groupChatId") REFERENCES bot_group_chat("organizationId", id) ON DELETE CASCADE`,
];
