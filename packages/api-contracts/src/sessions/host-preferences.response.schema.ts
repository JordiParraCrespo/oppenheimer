import {
  HOST_PREFERENCE_NAMES,
  HOST_PREFERENCE_SWITCHES,
  HOST_RELEASE_CHANNELS,
} from '@oppenheimer/shared/protocol';
import { z } from 'zod';

/** A host's preferences as they are in effect on it. */
export const hostPreferencesResponseSchema = z
  .object({
    idleStop: z
      .string()
      .meta({ description: '`default`, `off`, or minutes or hours (`90m`, `4h`).' }),
    agentUpdates: z.enum(HOST_PREFERENCE_SWITCHES),
    whatsapp: z.enum(HOST_PREFERENCE_SWITCHES),
    telegram: z.enum(HOST_PREFERENCE_SWITCHES),
    deviceScreenWidth: z
      .string()
      .meta({ description: '`default`, `full`, or pixels from 160 to 4096.' }),
    releaseChannel: z.enum(HOST_RELEASE_CHANNELS),
    pinned: z.array(z.enum(HOST_PREFERENCE_NAMES)).meta({
      description: 'Set by the runner’s environment on the host; this API cannot change them.',
    }),
    restarting: z
      .boolean()
      .meta({ description: 'Whether the runner is restarting to apply the change this answers.' }),
  })
  .meta({ id: 'HostPreferencesResponseDto' });
