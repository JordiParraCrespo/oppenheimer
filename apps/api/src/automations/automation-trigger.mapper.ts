import { type GmailTrackDto, gmailTrackSchema } from '@oppenheimer/shared';
import {
  SCHEDULE_FREQUENCIES,
  type ScheduleFrequency,
  type TriggerFilter,
} from '@oppenheimer/shared/automations';
import type { AutomationTriggerOrmEntity } from './database/automation-trigger.orm-entity';
import type { AutomationEntity } from './domain/automation.entity';
import type { AutomationTriggerProps, ScheduleTriggerConfig } from './domain/automation.types';
import { AutomationTriggerResponseDto } from './dtos/automation.response.dto';
import { asRecord, oneOf } from './infrastructure/stored-json.util';

/** A stored trigger's track, or null for one saved before tracking or no longer valid. */
export function storedTrack(value: unknown): GmailTrackDto | null {
  const parsed = gmailTrackSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * An automation's triggers between their `automation_trigger` rows, one
 * config shape per source, and what each answers on the wire.
 * `AutomationMapper` keeps the automation's own row and places these in it.
 */
export class AutomationTriggerMapper {
  static toDomain(record: AutomationTriggerOrmEntity): AutomationTriggerProps {
    const config = asRecord(record.config);
    if (record.source === 'schedule') {
      const schedule: ScheduleTriggerConfig = {
        frequency: oneOf<ScheduleFrequency>(SCHEDULE_FREQUENCIES, config.frequency) ?? 'daily',
        hour: Number(config.hour ?? 9),
        minute: Number(config.minute ?? 0),
        ...(Array.isArray(config.days) ? { days: config.days.map(Number) } : {}),
        ...(typeof config.dayOfMonth === 'number' ? { dayOfMonth: config.dayOfMonth } : {}),
        ...(typeof config.date === 'string' ? { date: config.date } : {}),
        ...(typeof config.expression === 'string' ? { expression: config.expression } : {}),
      };
      return {
        id: record.id,
        position: record.position,
        source: 'schedule',
        eventType: 'schedule',
        config: schedule,
        timezone: record.timezone ?? 'UTC',
        nextFireAt: record.nextFireAt ? new Date(record.nextFireAt) : null,
      };
    }
    if (record.source === 'webhook') {
      return {
        id: record.id,
        position: record.position,
        source: 'webhook',
        eventType: 'webhook_received',
        config: {},
        timezone: null,
        nextFireAt: null,
      };
    }
    const filter = asRecord(config.filter);
    const stored: TriggerFilter =
      filter.op === 'equals' && typeof filter.value === 'string'
        ? { op: 'equals', value: filter.value }
        : { op: 'any' };
    if (record.source === 'gmail') {
      return {
        id: record.id,
        position: record.position,
        source: 'gmail',
        eventType: record.eventType,
        config: {
          connectionId: String(config.connectionId ?? ''),
          filter: stored,
          track: storedTrack(config.track),
        },
        timezone: null,
        nextFireAt: null,
      };
    }
    if (record.source === 'slack') {
      return {
        id: record.id,
        position: record.position,
        source: 'slack',
        eventType: record.eventType,
        config: {
          accountId: String(config.accountId ?? ''),
          channels: Array.isArray(config.channels) ? config.channels.map(String) : [],
          filter: stored,
          threadReplies: config.threadReplies === true,
        },
        timezone: null,
        nextFireAt: null,
      };
    }
    return {
      id: record.id,
      position: record.position,
      source: 'github',
      eventType: record.eventType,
      config: {
        repositories: Array.isArray(config.repositories) ? config.repositories.map(String) : [],
        filter: stored,
      },
      timezone: null,
      nextFireAt: null,
    };
  }

  static toRecord(
    entity: AutomationEntity,
    trigger: AutomationTriggerProps,
  ): Omit<AutomationTriggerOrmEntity, 'createdAt' | 'updatedAt'> {
    return {
      id: trigger.id,
      organizationId: entity.organizationId,
      automationId: entity.id,
      position: trigger.position,
      source: trigger.source,
      eventType: trigger.eventType,
      config: { ...trigger.config },
      timezone: trigger.timezone,
      nextFireAt: trigger.nextFireAt,
    };
  }

  static toResponse(trigger: AutomationTriggerProps): AutomationTriggerResponseDto {
    const dto = new AutomationTriggerResponseDto();
    dto.id = trigger.id;
    dto.position = trigger.position;
    dto.source = trigger.source;
    dto.event = trigger.eventType;
    dto.nextFireAt = trigger.nextFireAt;
    if (trigger.source === 'schedule') {
      const { days, ...schedule } = trigger.config;
      dto.schedule = {
        ...schedule,
        ...(days ? { days: [...days] } : {}),
        timezone: trigger.timezone,
      };
    } else if (trigger.source === 'webhook') {
      // Nothing to show: the URL is the routine's (`BotRoutineResponseDto.webhook`).
    } else if (trigger.source === 'gmail') {
      dto.connectionId = trigger.config.connectionId;
      dto.query = trigger.config.filter.op === 'equals' ? trigger.config.filter.value : null;
      dto.track = trigger.config.track
        ? { ...trigger.config.track, states: [...trigger.config.track.states] }
        : null;
    } else if (trigger.source === 'slack') {
      dto.channels = trigger.config.channels;
      dto.author = trigger.config.filter.op === 'equals' ? trigger.config.filter.value : null;
      dto.threadReplies = trigger.config.threadReplies;
    } else {
      dto.repositories = trigger.config.repositories;
      dto.filter = trigger.config.filter;
    }
    return dto;
  }
}
