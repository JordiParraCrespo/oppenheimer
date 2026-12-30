import {
  workspaceBotApprovalPageResponseSchema,
  workspaceBotApprovalResponseSchema,
} from '@oppenheimer/api-contracts/bots-chat';
import { createZodDto } from 'nestjs-zod';

/** An approval read across the workspace's bots: the card, and whose it is. */
export class WorkspaceBotApprovalResponseDto extends createZodDto(
  workspaceBotApprovalResponseSchema,
) {}

/** One page of a workspace’s approvals in one status, newest first. */
export class WorkspaceBotApprovalPageResponseDto extends createZodDto(
  workspaceBotApprovalPageResponseSchema,
) {}
