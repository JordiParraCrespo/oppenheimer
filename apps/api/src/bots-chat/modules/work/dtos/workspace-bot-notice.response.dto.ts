import {
  workspaceBotNoticePageResponseSchema,
  workspaceBotNoticeResponseSchema,
} from '@oppenheimer/api-contracts/bots-chat';
import { createZodDto } from 'nestjs-zod';

/** A bot's latest notice, read across the workspace's bots (the Inbox). */
export class WorkspaceBotNoticeResponseDto extends createZodDto(workspaceBotNoticeResponseSchema) {}

/** One page of a workspace’s bot notices, newest first. */
export class WorkspaceBotNoticePageResponseDto extends createZodDto(
  workspaceBotNoticePageResponseSchema,
) {}
