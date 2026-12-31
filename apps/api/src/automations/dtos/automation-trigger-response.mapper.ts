import type { AutomationTriggerProps } from '../domain/automation.types';
import { AutomationTriggerResponseDto } from './automation.response.dto';

/** What each trigger answers on the wire, one shape per source. */
export class AutomationTriggerResponseMapper {
  static toResponse(trigger: AutomationTriggerProps): AutomationTriggerResponseDto {
    const dto = new AutomationTriggerResponseDto();
    dto.id = trigger.id;
    dto.position = trigger.position;
    dto.source = trigger.source;
    dto.event = trigger.eventType;
    dto.nextFireAt = trigger.nextFireAt?.toISOString() ?? null;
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
