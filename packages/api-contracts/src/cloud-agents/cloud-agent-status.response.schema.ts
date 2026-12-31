import { CLOUD_AGENT_PROVIDERS } from '@oppenheimer/shared';
import { instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** One vendor, and whether the caller can launch on it. */
export const cloudAgentProviderStatusSchema = z
  .object({
    id: z.enum(CLOUD_AGENT_PROVIDERS),
    label: z.string().meta({ example: 'Cursor' }),
    connected: z.boolean().meta({ description: 'Whether the caller stored a key for it.' }),
    keyName: z
      .string()
      .nullable()
      .meta({ description: 'The name the key has at the vendor. Null while none is connected.' }),
    keyHint: z
      .string()
      .nullable()
      .meta({ description: 'The key’s last four characters. Null while none is connected.' }),
    accountEmail: z.string().nullable().meta({
      description:
        'The vendor account it is. Null while none is connected, and when the vendor gives no address.',
    }),
    connectedAt: instantSchema
      .nullable()
      .meta({ description: 'When the key was last stored; null while none is connected.' }),
  })
  .meta({ id: 'CloudAgentProviderStatusDto' });

/** `GET /cloud-agents/status`: what the console shows Cloud agents from. */
export const cloudAgentStatusResponseSchema = z
  .object({
    configured: z.boolean().meta({
      description:
        'Whether this server can keep a vendor key at all (`CLOUD_AGENTS_KEY`). False: connecting answers CLOUD_AGENTS_003.',
    }),
    available: z
      .boolean()
      .meta({ description: 'Whether the caller can launch on at least one vendor.' }),
    providers: z
      .array(cloudAgentProviderStatusSchema)
      .meta({ description: 'Every vendor, in order.' }),
  })
  .meta({ id: 'CloudAgentStatusResponseDto' });
