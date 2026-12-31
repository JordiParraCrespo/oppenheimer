import { randomUUID } from 'node:crypto';
import { systemClock } from '@oppenheimer/backend-core';
import type { OutboxService } from '@oppenheimer/backend-ddd';
import type { DataSource } from 'typeorm';
import type { BotRepository } from '../../bots/database/bot.repository';
import { BotEntity } from '../../bots/domain/bot.entity';
import { userActor } from '../../bots/domain/bot.types';
import { BotDocumentEntity } from '../../bots/domain/documents/bot-document.entity';
import { BotConversationMapper } from '../database/bot-conversation.mapper';
import { BotConversationRepository } from '../database/bot-conversation.repository';
import { BotGoalMapper } from '../database/bot-goal.mapper';
import { BotLoopMapper } from '../database/bot-loop.mapper';
import { BotMessageMapper } from '../database/bot-message.mapper';
import { BotTurnMapper } from '../database/bot-turn.mapper';
import { BotTurnOrmEntity } from '../database/bot-turn.orm-entity';
import { BotTurnRepository } from '../database/bot-turn.repository';
import { BotMessageEntity } from '../domain/messages/bot-message.entity';
import { BotTurnEntity } from '../domain/turns/bot-turn.entity';

/**
 * The rows a bots-chat integration spec starts from, written the way every
 * one of them writes them: a workspace, a person, a bot with its two
 * documents, a person's message queued as a turn, and the turns' repository.
 */

/** A workspace; its id. */
export async function insertOrganization(dataSource: DataSource): Promise<string> {
  const id = randomUUID();
  await dataSource.query(
    `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
    [id, `acme-${id.slice(0, 8)}`],
  );
  return id;
}

/** A person; their id. */
export async function insertUser(dataSource: DataSource): Promise<string> {
  const id = randomUUID();
  await dataSource.query(
    `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
     VALUES ($1, 'Ana', $2, 'Ana', 'Díaz')`,
    [id, `${id}@example.com`],
  );
  return id;
}

/** A bot `userId` made, stored with an empty instructions document and `soul` as its soul. */
export async function insertBot(
  bots: BotRepository,
  props: { organizationId: string; userId: string; name: string; soul?: string },
): Promise<BotEntity> {
  const bot = BotEntity.createNew({
    organizationId: props.organizationId,
    createdByUserId: props.userId,
    name: props.name,
    description: '',
    avatarColor: 'mint',
    groupId: null,
    homeHostId: null,
    provider: 'anthropic',
  });
  const docs = (['soul', 'instructions'] as const).map((name) =>
    BotDocumentEntity.initial({
      organizationId: bot.organizationId,
      botId: bot.id,
      name,
      content: name === 'soul' ? (props.soul ?? '') : '',
      actor: userActor(props.userId),
    }),
  );
  expect(await bots.insert(bot, docs)).toBe('saved');
  return bot;
}

/** A person's message to `bot` and the turn it queues, neither stored yet. */
export function sentTurn(
  bot: BotEntity,
  userId: string,
  content: string,
  options: { steer?: boolean } = {},
): { turn: BotTurnEntity; message: BotMessageEntity } {
  const turn = BotTurnEntity.queue({
    organizationId: bot.organizationId,
    botId: bot.id,
    requestedByUserId: userId,
    provider: 'glm',
    model: 'glm-5.3',
    effort: null,
    steer: options.steer ?? false,
  });
  const message = BotMessageEntity.createNew({
    organizationId: bot.organizationId,
    botId: bot.id,
    turnId: turn.id,
    role: 'user',
    content,
    steps: [],
    position: 0,
  });
  return { turn, message };
}

/** The turns' repository over `dataSource`, with the mappers and conversations it reads through. */
export function botTurnRepository(
  dataSource: DataSource,
  outbox: OutboxService,
): BotTurnRepository {
  return new BotTurnRepository(
    dataSource.getRepository(BotTurnOrmEntity),
    outbox,
    new BotTurnMapper(),
    new BotMessageMapper(),
    new BotConversationRepository(dataSource, new BotConversationMapper()),
    new BotGoalMapper(),
    new BotLoopMapper(),
    systemClock,
  );
}
