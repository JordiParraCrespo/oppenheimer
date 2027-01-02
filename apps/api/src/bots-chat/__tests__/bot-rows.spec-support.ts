import { systemClock } from '@oppenheimer/backend-core';
import { newId, type OutboxService } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import type { DataSource } from 'typeorm';
import { BotMemoryClearRegistry } from '../../bots/application/bot-memory-clear.registry';
import type { BotRepository } from '../../bots/database/bot.repository';
import { BotChatStateRepository } from '../../bots/database/bot-chat-state.repository';
import { BotEntity } from '../../bots/domain/bot.entity';
import { userActor } from '../../bots/domain/bot.types';
import { BotDocumentEntity } from '../../bots/domain/documents/bot-document.entity';
import { BotConversationMapper } from '../database/bot-conversation.mapper';
import { BotConversationRepository } from '../database/bot-conversation.repository';
import { BotGoalMapper } from '../database/bot-goal.mapper';
import { BotLoopMapper } from '../database/bot-loop.mapper';
import { BotMemoryDreamClearRepository } from '../database/bot-memory-dream-clear.repository';
import { BotMessageMapper } from '../database/bot-message.mapper';
import { BotMessageWriteRepository } from '../database/bot-message-write.repository';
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
export async function insertOrganization(dataSource: DataSource): Promise<OrganizationId> {
  const id = newId<OrganizationId>();
  await dataSource.query(
    `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
    [id, `acme-${id.slice(0, 8)}`],
  );
  return id;
}

/** A person; their id. */
export async function insertUser(dataSource: DataSource): Promise<UserId> {
  const id = newId<UserId>();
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
  props: { organizationId: OrganizationId; userId: UserId; name: string; soul?: string },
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
    BotDocumentEntity.initial(
      {
        organizationId: bot.organizationId,
        botId: bot.id,
        name,
        content: name === 'soul' ? (props.soul ?? '') : '',
        actor: userActor(props.userId),
      },
      new Date(),
    ),
  );
  expect(await bots.insert(bot, docs)).toBe('saved');
  return bot;
}

/** A person's message to `bot` and the turn it queues, neither stored yet. */
export function sentTurn(
  bot: BotEntity,
  userId: UserId,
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

/** What the chat writes on a bot's row: the bots module's own, as `BotsModule` binds it. */
export const chatState = new BotChatStateRepository();

/** What stores a new message, as every repository that owes one is given it. */
export const messageWrites = new BotMessageWriteRepository(new BotMessageMapper(), chatState);

/** What goes with a cleared memory, as `BotsChatModule` contributes it. */
export function memoryClears(): BotMemoryClearRegistry {
  const clears = new BotMemoryClearRegistry();
  clears.registerAll([new BotMemoryDreamClearRepository()]);
  return clears;
}

/** The conversations' repository over `dataSource`. */
export function botConversationRepository(dataSource: DataSource): BotConversationRepository {
  return new BotConversationRepository(dataSource, new BotConversationMapper(), chatState);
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
    messageWrites,
    botConversationRepository(dataSource),
    new BotGoalMapper(),
    new BotLoopMapper(),
    systemClock,
  );
}
