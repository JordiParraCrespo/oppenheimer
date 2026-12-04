import type { ConfigService } from '@nestjs/config';
import { registerAs } from '@nestjs/config';
import { llmIsConfigured } from '@oppenheimer/backend-llm';
import { z } from 'zod';
import { parseEnv } from './env';
import { llmConfigFrom } from './llm.config';

/**
 * How a session is named from its first prompt.
 *
 * The provider is the deployment's LLM (`llm.config.ts`); what is set here is
 * only the naming job's own budget. **Optional, all of it**: a session whose
 * model title does not arrive in time — or a deployment with no model at all —
 * is named from its prompt's own words instead, so nothing here can fail a boot.
 */
const schema = z.object({
  /** A small, fast model for titles. Falls back to `LLM_MODEL`. */
  namerModel: z.string().min(1).optional(),
  /**
   * How long creating a session waits for a model title before it names the
   * session from the prompt's own words. It is on the create path, so it is
   * short: a title is not worth a slow button.
   */
  namerTimeoutMs: z.coerce.number().int().positive().default(2_000),
  /**
   * How long a live session sits quiet after its last conversation activity
   * before the Inbox lists it as unattended. Required in effect, with a
   * default: the reminder always runs, this only says when.
   */
  unattendedAfterMinutes: z.coerce.number().int().min(1).max(1_440).default(10),
});

/**
 * The `session_namer` capability. It needs a configured provider and a model
 * to ask; without either, sessions are still named, from their prompt.
 * `SessionNamingResolver` checks the same two things itself.
 */
export function sessionNamerIsConfigured(configService: ConfigService): boolean {
  const llm = llmConfigFrom(configService);
  const model = configService.get<string>('sessions.namerModel') ?? llm.model;
  return llmIsConfigured(llm) && Boolean(model);
}

export const sessionsConfig = registerAs('sessions', () =>
  parseEnv('sessions', schema, {
    namerModel: 'SESSION_NAMER_MODEL',
    namerTimeoutMs: 'SESSION_NAMER_TIMEOUT_MS',
    unattendedAfterMinutes: 'SESSION_UNATTENDED_AFTER_MINUTES',
  }),
);
