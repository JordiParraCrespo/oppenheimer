import { HOST_STATUSES } from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { listPageMetaSchema, pageSchema } from '../common/index.js';
import {
  hostMachineResponseSchema,
  hostNetworkResponseSchema,
  hostVitalsResponseSchema,
} from './host-metadata.response.schema.js';

const hostStatusSchema = z.enum(HOST_STATUSES).meta({
  id: 'HostStatus',
  description:
    'One word for the row: `running` (online with a session whose agent is up), `idle` (online, nothing running), `offline` (no recent heartbeat) or `unpaired`. Derived on read from `online`, `runningSessionCount` and `unpairedAt`.',
});

export const hostResponseSchema = z
  .object({
    id: uuidSchema,
    ownerUserId: uuidSchema.meta({
      description: 'The person who paired this machine. A host has no workspace.',
    }),
    name: z.string().meta({ example: 'Dev box' }),
    hostname: z.string().nullable().optional().meta({
      description: 'Null until the runner has reported it.',
      example: 'jordis-macbook.local',
    }),
    os: z
      .string()
      .nullable()
      .optional()
      .meta({ description: 'Null until the runner has reported it.', example: 'macos' }),
    arch: z
      .string()
      .nullable()
      .optional()
      .meta({ description: 'Null until the runner has reported it.', example: 'arm64' }),
    runnerVersion: z
      .string()
      .nullable()
      .optional()
      .meta({ description: 'Null until the runner has reported it.', example: '0.3.1' }),
    capabilities: z.record(z.string(), z.unknown()).nullable().optional().meta({
      description:
        'What the runner last reported: the tools it found and their versions, the agents on PATH, free disk. A hint for the UI, never a gate — a session opens on a machine without the agent installed. Null until it has reported.',
    }),
    publicKeyFingerprint: z.string().meta({
      description:
        'SHA-256 of the host’s Ed25519 public key, hex. The key itself stays server-side.',
      example: '9f2c…',
    }),
    online: z.boolean().meta({
      description:
        'Whether the runner has sent a heartbeat recently enough to be considered attached. Derived on read, never stored.',
    }),
    status: hostStatusSchema,
    runningSessionCount: z.number().min(0).meta({
      description:
        'Sessions on this host that are neither stopped nor resolved — what removing the host would stop. Counted across every workspace, because the host is one person’s.',
    }),
    startsCloudSessions: z.boolean().nullable().optional().meta({
      description:
        'Whether the host can start a Claude Code cloud session now: online, its runner takes `session.cloud`, and `claude` is installed. Null when online but not known on the replica that answered.',
    }),
    startsCodexCloudSessions: z.boolean().nullable().optional().meta({
      description:
        'Whether the host can start a Codex cloud task now: online, its runner takes `session.cloud.codex`, and `codex` is installed. Null when online but not known on the replica that answered.',
    }),
    startsAntigravityCloudSessions: z.boolean().nullable().optional().meta({
      description:
        'Whether the host can open an Antigravity conversation in Google’s Remote Agents now: online, its runner takes `session.cloud.antigravity`, and `agy` is installed. Null when online but not known on the replica that answered.',
    }),
    claudeAccount: z.string().nullable().optional().meta({
      description:
        'The claude.ai account (email) the host’s `claude` is signed in as: the account a Claude Code cloud session started there runs on. Null when it is not signed in, or its runner does not report it.',
    }),
    lastSeenAt: instantSchema
      .nullable()
      .optional()
      .meta({ description: 'Its last heartbeat; null until the first.' }),
    machine: hostMachineResponseSchema
      .nullable()
      .optional()
      .meta({ description: 'What the machine is. Null until the runner has reported its facts.' }),
    vitals: hostVitalsResponseSchema
      .nullable()
      .optional()
      .meta({ description: 'Its last live numbers. Null until its first link.' }),
    network: hostNetworkResponseSchema
      .nullable()
      .optional()
      .meta({ description: 'Where its current (or last) link came from. Null until one has.' }),
    unpairedAt: instantSchema.nullable().optional().meta({
      description:
        'When the host was unpaired. The row is kept so its history survives. Null while it is paired.',
    }),
    createdAt: instantSchema,
    updatedAt: instantSchema,
  })
  .meta({ id: 'HostResponseDto' });

/** One page of the hosts a person reaches, newest first. */
export const hostPageResponseSchema = pageSchema(hostResponseSchema, listPageMetaSchema).meta({
  id: 'HostPageResponseDto',
});
