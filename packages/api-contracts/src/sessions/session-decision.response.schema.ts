import { z } from 'zod';

/**
 * What a session's agent waits on the person for, as the runner read it
 * (`SessionDecision` in `@oppenheimer/shared`): an
 * `AskUserQuestion` call, or Claude Code's permission dialog. Answered with
 * `POST /sessions/{id}/decision`, naming its `id`.
 */
export const sessionDecisionQuestionOptionResponseSchema = z
  .object({
    label: z.string().meta({ example: 'Tokens and components' }),
    description: z
      .string()
      .nullable()
      .meta({ description: 'What picking it means; null when the agent did not say.' }),
  })
  .meta({ id: 'SessionDecisionQuestionOptionResponseDto' });

export const sessionDecisionQuestionResponseSchema = z
  .object({
    header: z.string().nullable().meta({
      description: 'The chip over it in the terminal; null when the agent gave none.',
      example: 'Scope',
    }),
    question: z.string().meta({ example: 'What should the design system cover?' }),
    multiSelect: z.boolean().meta({ description: 'Several options may be picked.' }),
    options: z.array(sessionDecisionQuestionOptionResponseSchema),
  })
  .meta({ id: 'SessionDecisionQuestionResponseDto' });

/** An `AskUserQuestion` call the agent's transcript holds with no result yet. */
export const sessionQuestionDecisionResponseSchema = z
  .object({
    kind: z.literal('question'),
    id: z.string().meta({ description: 'The call’s `tool_use_id`.' }),
    questions: z.array(sessionDecisionQuestionResponseSchema),
  })
  .meta({ id: 'SessionQuestionDecisionResponseDto' });

export const sessionPermissionOptionResponseSchema = z
  .object({
    label: z.string().meta({ example: 'Yes' }),
  })
  .meta({ id: 'SessionPermissionOptionResponseDto' });

/** Claude Code's permission dialog, read off the bottom of the agent's screen. */
export const sessionPermissionDecisionResponseSchema = z
  .object({
    kind: z.literal('permission'),
    id: z
      .string()
      .meta({ description: 'A hash of what the dialog says: stable while it is on screen.' }),
    title: z.string().meta({ example: 'Do you want to proceed?' }),
    detail: z.string().nullable().meta({
      description:
        'What it asks about, above the question: a command, a file. Null when the dialog shows nothing there.',
    }),
    options: z
      .array(sessionPermissionOptionResponseSchema)
      .meta({ description: 'In screen order; the answer names one by its index.' }),
  })
  .meta({ id: 'SessionPermissionDecisionResponseDto' });
