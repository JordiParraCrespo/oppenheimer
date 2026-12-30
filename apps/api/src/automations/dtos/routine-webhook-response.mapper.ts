import type { ReceivedWebhook, RoutineWebhookView } from '../domain/routines/routine-webhook.types';
import {
  IssuedRoutineWebhookResponseDto,
  RoutineWebhookReceivedResponseDto,
  RoutineWebhookResponseDto,
} from './routine-webhook.response.dto';

/** A routine's webhook as its routes answer it: the URL's view, a URL just issued, a POST received. */
export class RoutineWebhookResponseMapper {
  /** A URL just issued: its view, and the URL and secret this one answer carries. */
  static issuedToResponse(
    webhook: RoutineWebhookView,
    origin: string,
    token: string,
    signingSecret: string | null,
  ): IssuedRoutineWebhookResponseDto {
    return Object.assign(
      new IssuedRoutineWebhookResponseDto(),
      RoutineWebhookResponseMapper.toResponse(webhook),
      {
        url: `${origin.replace(/\/+$/, '')}/api/v1/routine-webhooks/${token}`,
        signingSecret,
      },
    );
  }

  static receivedToResponse(received: ReceivedWebhook): RoutineWebhookReceivedResponseDto {
    const dto = new RoutineWebhookReceivedResponseDto();
    dto.runId = received.runId;
    dto.status = received.status;
    dto.skipReason = received.skipReason;
    return dto;
  }

  static toResponse(webhook: RoutineWebhookView): RoutineWebhookResponseDto {
    const dto = new RoutineWebhookResponseDto();
    dto.tokenPrefix = webhook.tokenPrefix;
    dto.signed = webhook.signed;
    dto.issuedAt = webhook.issuedAt.toISOString();
    dto.lastReceivedAt = webhook.lastReceivedAt?.toISOString() ?? null;
    return dto;
  }
}
