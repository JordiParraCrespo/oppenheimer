import { registerAs } from '@nestjs/config';
import { absoluteUrlSchema } from '@oppenheimer/shared';
import { z } from 'zod';
import { parseEnv } from './env';

/**
 * Cloud agents.
 *
 * `sealKey` is optional capability config: it is the AES-256-GCM key a
 * person's vendor key (Cursor's) is sealed under, 32 bytes as base64. With it
 * the `cloud_agents` capability is on; without it the credential and launch
 * routes answer `CLOUD_AGENTS_003`, and nothing else in the API is affected.
 */
const schema = z.object({
  sealKey: z.string().optional(),
  /**
   * Cursor's API, defaulted rather than optional: a deployment talks to
   * Cursor, and this is the seam an end-to-end run points at a stub.
   */
  cursorApiUrl: absoluteUrlSchema.default('https://api.cursor.com'),
});

export const cloudAgentsConfig = registerAs('cloudAgents', () =>
  parseEnv(
    'cloudAgents',
    schema,
    {
      sealKey: 'CLOUD_AGENTS_KEY',
      cursorApiUrl: 'CLOUD_AGENTS_CURSOR_API_URL',
    },
    { sealKey: 'cloudAgents' },
  ),
);
