import { z } from 'zod/v4';

/**
 * A slash command the session's agent takes, for the chat composer's `/`
 * menu: one of the project's skills (`.claude/skills/<name>/SKILL.md`) or
 * commands (`.claude/commands/<name>.md`, a subfolder joined with `:`), read
 * from the folder the agent runs in.
 */
export const chatCommandSchema = z.object({
  name: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/),
  kind: z.enum(['skill', 'command']),
  description: z.string().max(300).optional(),
});

export type ChatCommand = z.infer<typeof chatCommandSchema>;
