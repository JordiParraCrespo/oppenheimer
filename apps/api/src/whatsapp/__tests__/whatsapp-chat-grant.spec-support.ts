import { randomBytes } from 'node:crypto';
import type { BotId, OrganizationId, UserId } from '@oppenheimer/shared';
import type { DataSource } from 'typeorm';

/** A linked number of the person's, and a chat it allows that one of the workspace's bots answers. */
export async function allowWhatsappChat(
  dataSource: DataSource,
  { userId, organizationId }: { userId: UserId; organizationId: OrganizationId },
): Promise<{ botId: BotId }> {
  const [grant] = await dataSource.query(
    `WITH "h" AS (
       INSERT INTO "host" ("ownerUserId", "name", "publicKey", "publicKeyFingerprint")
       VALUES ($1, 'devbox', 'key', $3) RETURNING "id"),
     "b" AS (
       INSERT INTO "bot" ("organizationId", "name") VALUES ($2, 'Shop') RETURNING "id"),
     "a" AS (
       INSERT INTO "whatsapp_account" ("organizationId", "userId", "hostId", "label")
       SELECT $2, $1, "id", 'Spare' FROM "h" RETURNING "id")
     INSERT INTO "whatsapp_chat_grant" ("organizationId", "accountId", "chatId", "chatKind", "botId")
     SELECT $2, "a"."id", '34600000000@s.whatsapp.net', 'direct', "b"."id" FROM "a", "b"
     RETURNING "botId"`,
    [userId, organizationId, randomBytes(32).toString('hex')],
  );
  return grant;
}
