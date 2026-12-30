import {
  botFollowUpPageMetaSchema,
  botFollowUpPageResponseSchema,
  botFollowUpResponseSchema,
} from '@oppenheimer/api-contracts/bots-chat';
import { createZodDto } from 'nestjs-zod';

/** A follow-up a bot promised with `check_back`, and where its checks stand. */
export class BotFollowUpResponseDto extends createZodDto(botFollowUpResponseSchema) {}

export class BotFollowUpPageMetaDto extends createZodDto(botFollowUpPageMetaSchema) {}

/** One page of a bot's follow-ups, newest first. */
export class BotFollowUpPageResponseDto extends createZodDto(botFollowUpPageResponseSchema) {}
