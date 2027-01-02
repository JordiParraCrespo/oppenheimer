import type {
  BotDocumentResponseDto,
  BotDocumentRevisionResponseDto,
  BotGroupResponseDto,
  BotMemoryFactResponseDto,
  BotPermissionsResponseDto,
  BotResponseDto,
  BotRoutineResponseDto,
  BotSkillResponseDto,
  ChatgptLoginResponseDto,
  ModelProviderCredentialResponseDto,
  PersonAboutResponseDto,
  PersonFactPageResponseDto,
  RoutineWebhookResponseDto,
} from '@oppenheimer/api-client';
import { triggerOf } from '../automations/automations.repository';
import {
  BotDocumentEntity,
  BotDocumentRevisionEntity,
  BotEntity,
  BotGroupEntity,
  BotMemoryFactEntity,
  BotRoutineEntity,
  type BotRoutineWebhook,
  BotSkillEntity,
  ChatgptLoginEntity,
  ModelProviderEntity,
  ModelProviderKeyEntity,
  type PersonAbout,
  type PersonFactPage,
} from './bot.entity';
import { BotPermissionsEntity } from './bot-permissions.entity';

export function toBot(dto: BotResponseDto): BotEntity {
  return new BotEntity({
    id: dto.id,
    name: dto.name,
    description: dto.description,
    avatarColor: dto.avatarColor,
    groupId: dto.groupId,
    position: dto.position,
    homeHostId: dto.homeHostId,
    provider: dto.provider,
    model: dto.model,
    effort: dto.effort,
    permission: dto.permission,
    learnAutomatically: dto.learnAutomatically,
    createdAt: new Date(dto.createdAt),
    updatedAt: new Date(dto.updatedAt),
    lastActivityAt: new Date(dto.lastActivityAt),
    lastMessagePreview: dto.lastMessagePreview,
    sections: dto.sections,
    unread: dto.unread,
    urgentNoticesTo: dto.urgentNoticesTo ?? null,
    runtime: dto.runtime,
  });
}

export function toProvider(dto: ModelProviderCredentialResponseDto): ModelProviderEntity {
  return new ModelProviderEntity(
    dto.provider,
    dto.configured,
    dto.keyHint,
    dto.updatedAt ? new Date(dto.updatedAt) : null,
    dto.isDefault,
    dto.keys.map(
      (key) =>
        new ModelProviderKeyEntity(key.id, key.keyHint, key.spentAt ? new Date(key.spentAt) : null),
    ),
  );
}

export function toChatgptLogin(dto: ChatgptLoginResponseDto): ChatgptLoginEntity {
  return new ChatgptLoginEntity(
    dto.flowId,
    dto.userCode,
    dto.verificationUrl,
    dto.intervalSeconds,
    new Date(dto.expiresAt),
  );
}

export function toGroup(dto: BotGroupResponseDto): BotGroupEntity {
  return new BotGroupEntity(dto.id, dto.name, dto.position, new Date(dto.createdAt));
}

export function toDocument(dto: BotDocumentResponseDto): BotDocumentEntity {
  return new BotDocumentEntity(
    dto.name,
    dto.content,
    dto.revision,
    dto.updatedBy,
    new Date(dto.updatedAt),
  );
}

export function toRevision(dto: BotDocumentRevisionResponseDto): BotDocumentRevisionEntity {
  return new BotDocumentRevisionEntity(
    dto.id,
    dto.name,
    dto.revision,
    dto.content,
    dto.author,
    dto.note,
    dto.revertedFrom,
    new Date(dto.createdAt),
  );
}

export function toRoutine(dto: BotRoutineResponseDto): BotRoutineEntity {
  return new BotRoutineEntity(
    dto.id,
    dto.botId,
    dto.name,
    dto.prompt,
    dto.status,
    dto.pausedReason != null,
    dto.nextRunAt ? new Date(dto.nextRunAt) : null,
    dto.triggers.flatMap((trigger) => triggerOf(trigger) ?? []),
    dto.lastRun ? { status: dto.lastRun.status, createdAt: new Date(dto.lastRun.createdAt) } : null,
    new Date(dto.updatedAt),
    dto.webhook ? toRoutineWebhook(dto.webhook) : null,
    dto.recentRuns.map((run) => ({
      id: run.id,
      status: run.status,
      skipReason: run.skipReason ?? null,
      report: run.report ?? null,
      notice: run.notice ?? null,
      createdAt: new Date(run.createdAt),
    })),
    dto.pausedReason ?? null,
  );
}

export function toRoutineWebhook(dto: RoutineWebhookResponseDto): BotRoutineWebhook {
  return {
    tokenPrefix: dto.tokenPrefix,
    signed: dto.signed,
    issuedAt: new Date(dto.issuedAt),
    lastReceivedAt: dto.lastReceivedAt ? new Date(dto.lastReceivedAt) : null,
  };
}

export function toFact(dto: BotMemoryFactResponseDto): BotMemoryFactEntity {
  return new BotMemoryFactEntity(
    dto.id,
    dto.content,
    dto.source,
    dto.tier,
    dto.scope,
    dto.botId,
    new Date(dto.createdAt),
    new Date(dto.updatedAt),
  );
}

export function toPersonAbout(dto: PersonAboutResponseDto): PersonAbout {
  return { about: dto.about, updatedAt: dto.updatedAt ? new Date(dto.updatedAt) : null };
}

export function toPersonFactPage(dto: PersonFactPageResponseDto): PersonFactPage {
  return {
    facts: dto.data.map(toFact),
    nextCursor: dto.meta.nextCursor,
    total: dto.meta.total,
  };
}

export function toSkill(dto: BotSkillResponseDto): BotSkillEntity {
  return new BotSkillEntity(
    dto.id,
    dto.name,
    dto.description,
    dto.body,
    dto.userInvocable,
    dto.modelInvocable,
    dto.source,
    new Date(dto.createdAt),
    new Date(dto.updatedAt),
    dto.pinned,
    dto.archivedAt ? new Date(dto.archivedAt) : null,
    dto.revision,
  );
}

export function toPermissions(dto: BotPermissionsResponseDto): BotPermissionsEntity {
  return new BotPermissionsEntity(
    dto.preset,
    dto.groups.map((row) => ({ ...row })),
    dto.tools.map((tool) => ({ ...tool })),
    dto.grants.map((grant) => ({ ...grant, createdAt: new Date(grant.createdAt) })),
    dto.rules.map((rule) => ({ ...rule, createdAt: new Date(rule.createdAt) })),
  );
}
