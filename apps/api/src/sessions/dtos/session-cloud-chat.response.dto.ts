import {
  appendedCloudTranscriptResponseSchema,
  claimedCloudRepliesResponseSchema,
  claimedCloudReplyResponseSchema,
  cloudChatReplyResponseSchema,
  cloudChatResponseSchema,
  collectedCloudReplyResponseSchema,
  confirmedCloudReplyResponseSchema,
  recordedCloudEventsResponseSchema,
  releasedCloudReplyResponseSchema,
  sentCloudReplyResponseSchema,
} from '@oppenheimer/api-contracts/sessions';
import { createZodDto } from 'nestjs-zod';

/** `POST /v1/sessions/cloud-transcript`. */
export class AppendedCloudTranscriptResponseDto extends createZodDto(
  appendedCloudTranscriptResponseSchema,
) {}

/** A reply typed in a cloud session's chat. */
export class CloudChatReplyResponseDto extends createZodDto(cloudChatReplyResponseSchema) {}

/** `POST /v1/sessions/cloud-replies/take`. */
export class CollectedCloudReplyResponseDto extends createZodDto(
  collectedCloudReplyResponseSchema,
) {}

/** `GET /v1/sessions/{id}/cloud-chat`. */
export class CloudChatResponseDto extends createZodDto(cloudChatResponseSchema) {}

/** `POST /v1/sessions/{id}/cloud-replies`. */
export class SentCloudReplyResponseDto extends createZodDto(sentCloudReplyResponseSchema) {}

/** `POST /v1/sessions/cloud-events`. */
export class RecordedCloudEventsResponseDto extends createZodDto(
  recordedCloudEventsResponseSchema,
) {}

/** A reply the browser extension claimed, to post on claude.ai. */
export class ClaimedCloudReplyResponseDto extends createZodDto(claimedCloudReplyResponseSchema) {}

/** `POST /v1/sessions/cloud-replies/claim`. */
export class ClaimedCloudRepliesResponseDto extends createZodDto(
  claimedCloudRepliesResponseSchema,
) {}

/** `POST /v1/sessions/cloud-replies/{replyId}/release`. */
export class ReleasedCloudReplyResponseDto extends createZodDto(releasedCloudReplyResponseSchema) {}

/** `POST /v1/sessions/cloud-replies/{replyId}/delivered`. */
export class ConfirmedCloudReplyResponseDto extends createZodDto(
  confirmedCloudReplyResponseSchema,
) {}
