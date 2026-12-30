import {
  workspaceMemberResponseSchema,
  workspacePageResponseSchema,
  workspaceResponseSchema,
} from '@oppenheimer/api-contracts/organizations';
import { createZodDto } from 'nestjs-zod';

/** Response contract for a workspace (Better Auth team) inside an organization. */
export class WorkspaceResponseDto extends createZodDto(workspaceResponseSchema) {}

export class WorkspaceMemberResponseDto extends createZodDto(workspaceMemberResponseSchema) {}

/** One page of workspaces, oldest first. */
export class WorkspacePageResponseDto extends createZodDto(workspacePageResponseSchema) {}
