import {
  botApprovalPageResponseSchema,
  botApprovalResponseSchema,
} from '@oppenheimer/api-contracts/bots-chat';
import { createZodDto } from 'nestjs-zod';

/** A Needs input card: one call of an asking tool, waiting for the owner or decided. */
export class BotApprovalResponseDto extends createZodDto(botApprovalResponseSchema) {}

/** One page of a bot's approvals, newest first. */
export class BotApprovalPageResponseDto extends createZodDto(botApprovalPageResponseSchema) {}
