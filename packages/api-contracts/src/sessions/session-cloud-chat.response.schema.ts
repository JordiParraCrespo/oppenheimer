import { CLOUD_CHAT_SOURCES, CLOUD_REPLY_DELIVERIES } from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** `POST /v1/sessions/cloud-transcript`. */
export const appendedCloudTranscriptResponseSchema = z
  .object({
    accepted: z
      .number()
      .meta({ description: 'How many of the lines were new; a resent line is not.' }),
  })
  .meta({ id: 'AppendedCloudTranscriptResponseDto' });

/** A reply typed in a cloud session's chat. */
export const cloudChatReplyResponseSchema = z
  .object({
    id: uuidSchema,
    text: z.string(),
    authorId: uuidSchema
      .nullable()
      .optional()
      .meta({ description: 'Who typed it; null once their account is deleted.' }),
    createdAt: instantSchema,
    collectedAt: instantSchema
      .nullable()
      .optional()
      .meta({ description: 'When it reached the agent, by either way; null while it waits.' }),
    deliveredVia: z.enum(CLOUD_REPLY_DELIVERIES).nullable().optional().meta({
      description:
        'How it reached the agent: `hook`, the session’s Stop hook took it at the end of a turn; `host`, a host signed in to the session’s claude.ai account sent it, which wakes an idle session; `browser`, the browser extension posted it on claude.ai as its author, which the session runs at once. Null while it waits.',
    }),
  })
  .meta({ id: 'CloudChatReplyResponseDto' });

/** `POST /v1/sessions/cloud-replies/take`. */
export const collectedCloudReplyResponseSchema = z
  .object({
    text: z
      .string()
      .nullable()
      .optional()
      .meta({ description: 'The reply for the agent; null when none came within the wait.' }),
  })
  .meta({ id: 'CollectedCloudReplyResponseDto' });

/** `GET /v1/sessions/{id}/cloud-chat`. */
export const cloudChatResponseSchema = z
  .object({
    lines: z.array(z.string()).meta({
      description:
        'Transcript lines from `from` on, each as Claude Code wrote it (JSON text): the same lines a runner sends for a host session’s chat.',
    }),
    next: z.number().meta({ description: 'The number to ask from next.' }),
    held: z.number().meta({
      description:
        'How many lines the copy holds before `next`. A reader that has read fewer since it read with no `from` missed lines that landed below what it read (a stretch of the log sent after a newer one): read again with no `from`.',
    }),
    source: z.enum(CLOUD_CHAT_SOURCES).meta({
      description:
        'Where the lines come from: `hook`, the transcript the session’s hook sends; `browser`, the session’s log on claude.ai, which the browser extension reads. When it changes, the lines are numbered anew: read again from 0.',
    }),
    replies: z
      .array(cloudChatReplyResponseSchema)
      .meta({ description: 'The replies typed here, oldest first.' }),
  })
  .meta({ id: 'CloudChatResponseDto' });

/** `POST /v1/sessions/{id}/cloud-replies`. */
export const sentCloudReplyResponseSchema = z
  .object({
    id: uuidSchema.meta({ description: 'The reply, as the chat lists it.' }),
  })
  .meta({ id: 'SentCloudReplyResponseDto' });

/** `POST /v1/sessions/cloud-events`. */
export const recordedCloudEventsResponseSchema = z
  .object({
    sessionId: uuidSchema.nullable().optional().meta({
      description: 'The session the events are kept under; null for one closed in the console.',
    }),
    accepted: z
      .number()
      .meta({ description: 'How many of the events were new; one already held is not.' }),
  })
  .meta({ id: 'RecordedCloudEventsResponseDto' });

/** A reply the browser extension claimed, to post on claude.ai. */
export const claimedCloudReplyResponseSchema = z
  .object({
    id: uuidSchema,
    cloudSessionId: z
      .string()
      .meta({ description: 'The claude.ai session to post it to (`session_…`).' }),
    text: z.string().meta({ description: 'What the person typed, to post as their message.' }),
  })
  .meta({ id: 'ClaimedCloudReplyResponseDto' });

/** `POST /v1/sessions/cloud-replies/claim`. */
export const claimedCloudRepliesResponseSchema = z
  .object({
    replies: z.array(claimedCloudReplyResponseSchema).meta({ description: 'Oldest first.' }),
  })
  .meta({ id: 'ClaimedCloudRepliesResponseDto' });

/** `POST /v1/sessions/cloud-replies/{replyId}/release`. */
export const releasedCloudReplyResponseSchema = z
  .object({
    released: z
      .boolean()
      .meta({ description: 'Whether it was the caller’s claim, now handed back.' }),
  })
  .meta({ id: 'ReleasedCloudReplyResponseDto' });

/** `POST /v1/sessions/cloud-replies/{replyId}/delivered`. */
export const confirmedCloudReplyResponseSchema = z
  .object({
    delivered: z
      .boolean()
      .meta({ description: 'Whether it was the caller’s claim, still held, now final.' }),
  })
  .meta({ id: 'ConfirmedCloudReplyResponseDto' });
