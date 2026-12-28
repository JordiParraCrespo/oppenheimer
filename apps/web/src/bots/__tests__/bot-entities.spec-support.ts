import type { BotEntity } from '@oppenheimer/frontend-consumer';
import { botEntity as baseBotEntity } from '@oppenheimer/frontend-consumer/testing';

/** A bot for the bots' specs: every field holds an ordinary value, and a spec names only the ones it is about. */
const AT = new Date('2026-10-15T09:00:00Z');

export function botEntity(
  fields: Partial<
    Pick<
      BotEntity,
      'id' | 'name' | 'groupId' | 'position' | 'updatedAt' | 'lastActivityAt' | 'avatarColor'
    >
  > = {},
): BotEntity {
  const id = fields.id ?? 'bot-1';
  return baseBotEntity({
    id,
    name: fields.name ?? id,
    avatarColor: fields.avatarColor ?? 'mint',
    groupId: fields.groupId ?? null,
    position: fields.position ?? 0,
    permission: 'ask',
    createdAt: AT,
    updatedAt: fields.updatedAt ?? AT,
    lastActivityAt: fields.lastActivityAt ?? AT,
  });
}
