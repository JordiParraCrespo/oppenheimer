import {
  sessionDecisionQuestionOptionResponseSchema,
  sessionDecisionQuestionResponseSchema,
  sessionPermissionDecisionResponseSchema,
  sessionPermissionOptionResponseSchema,
  sessionQuestionDecisionResponseSchema,
} from '@oppenheimer/api-contracts/sessions';
import { createZodDto } from 'nestjs-zod';

/**
 * What a session's agent waits on the person for, as the runner read it
 * (`SessionDecision` in `@oppenheimer/shared`): an
 * `AskUserQuestion` call, or Claude Code's permission dialog. Answered with
 * `POST /sessions/{id}/decision`, naming its `id`.
 */
export class SessionDecisionQuestionOptionResponseDto extends createZodDto(
  sessionDecisionQuestionOptionResponseSchema,
) {}

export class SessionDecisionQuestionResponseDto extends createZodDto(
  sessionDecisionQuestionResponseSchema,
) {}

/** An `AskUserQuestion` call the agent's transcript holds with no result yet. */
export class SessionQuestionDecisionResponseDto extends createZodDto(
  sessionQuestionDecisionResponseSchema,
) {}

export class SessionPermissionOptionResponseDto extends createZodDto(
  sessionPermissionOptionResponseSchema,
) {}

/** Claude Code's permission dialog, read off the bottom of the agent's screen. */
export class SessionPermissionDecisionResponseDto extends createZodDto(
  sessionPermissionDecisionResponseSchema,
) {}

export type SessionDecisionResponseDto =
  | SessionQuestionDecisionResponseDto
  | SessionPermissionDecisionResponseDto;
