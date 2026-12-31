import { instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** What the machine is: `host_inventory`, as the host row shows it. */
export const hostMachineResponseSchema = z
  .object({
    osName: z.string().nullable().optional().meta({
      description: 'Null when the runner did not report it.',
      example: 'Ubuntu 24.04.1 LTS',
    }),
    kernelVersion: z.string().nullable().optional().meta({
      description: 'Null when the runner did not report it.',
      example: '6.8.0-45-generic',
    }),
    cpuModel: z
      .string()
      .nullable()
      .optional()
      .meta({ description: 'Null when the runner did not report it.', example: 'AMD EPYC 7B13' }),
    cpuCount: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'Null when the runner did not report it.', example: 32 }),
    memoryTotalBytes: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'Null when the runner did not report it.', example: 68719476736 }),
    diskTotalBytes: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'Null when the runner did not report it.', example: 1000000000000 }),
    virtualization: z.string().nullable().optional().meta({
      description:
        '`none`, `vm` or `container`, as the runner read it from local files. Null when it did not report it.',
      example: 'vm',
    }),
    cloudProvider: z.string().nullable().optional().meta({
      description:
        'The vendor the firmware names; never the answer of a metadata call. Null when it names none.',
      example: 'hetzner',
    }),
    timezone: z
      .string()
      .nullable()
      .optional()
      .meta({ description: 'Null when the runner did not report it.', example: 'Europe/Madrid' }),
    bootedAt: instantSchema
      .nullable()
      .optional()
      .meta({ description: 'When the machine started; null when the runner did not report it.' }),
    channel: z.string().nullable().optional().meta({
      description: 'The release channel the runner follows; null until a heartbeat has said it.',
      example: 'stable',
    }),
    serviceManager: z.string().nullable().optional().meta({
      description: 'What keeps the runner running; null when the runner did not report it.',
      example: 'systemd',
    }),
    changedAt: instantSchema.meta({
      description: 'When the machine last changed, not when it last reported.',
    }),
  })
  .meta({ id: 'HostMachineResponseDto' });

/** Its last live numbers: `host_presence`. */
export const hostVitalsResponseSchema = z
  .object({
    connectedAt: instantSchema.nullable().optional().meta({
      description: 'When the current (or last) link opened. Null when none was recorded.',
    }),
    roundTripMillis: z.number().nullable().optional().meta({
      description: 'The link’s last ping/pong. Null until one has been measured.',
      example: 41,
    }),
    loadAverage: z.number().nullable().optional().meta({
      description: 'One-minute load average. Null until the runner has reported it.',
      example: 1.25,
    }),
    memoryAvailableBytes: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'Null until the runner has reported it.' }),
    diskFreeBytes: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'Null until the runner has reported it.' }),
  })
  .meta({ id: 'HostVitalsResponseDto' });

/**
 * Where the host's current (or last) link came from: the public address the
 * control plane saw, and what DB-IP Lite says about it. Geography requires
 * attribution: "IP geolocation by DB-IP".
 */
export const hostNetworkResponseSchema = z
  .object({
    ip: z.string().meta({ example: '203.0.113.7' }),
    countryCode: z.string().nullable().optional().meta({
      description: 'Null when nothing is known of where the address is, as for a private one.',
      example: 'ES',
    }),
    region: z.string().nullable().optional().meta({
      description: 'Null when nothing is known of where the address is, as for a private one.',
      example: 'Catalonia',
    }),
    city: z.string().nullable().optional().meta({
      description: 'Null when nothing is known of where the address is, as for a private one.',
      example: 'Barcelona',
    }),
    asn: z.number().nullable().optional().meta({
      description:
        'The network the address belongs to; null when it is not known, as for a private one.',
      example: 24940,
    }),
    asnOrg: z.string().nullable().optional().meta({
      description: 'Who runs that network; null when it is not known, as for a private address.',
      example: 'Hetzner Online GmbH',
    }),
    firstSeenAt: instantSchema,
    lastSeenAt: instantSchema,
  })
  .meta({ id: 'HostNetworkResponseDto' });

export const hostTimelineEntryResponseSchema = z
  .object({
    id: z.string().meta({ description: 'Opaque; increases with time.' }),
    kind: z.enum([
      'paired',
      'renamed',
      'unpaired',
      'facts_changed',
      'network_changed',
      'runner_updated',
      'runner_rolled_back',
    ]),
    payload: z.record(z.string(), z.unknown()).meta({
      description:
        '`renamed`: `{ from, to }`. `facts_changed`: `{ changed: { field: [before, after] } }`. `network_changed`: `{ from, to }` networks, each without its `ip` once the host has not been seen on it for `RETENTION_HOST_NETWORK_DAYS` (90 by default). `runner_updated`: `{ from, to }` versions.',
    }),
    occurredAt: instantSchema,
  })
  .meta({ id: 'HostTimelineEntryResponseDto' });

export const hostTimelinePageResponseSchema = z
  .object({
    entries: z.array(hostTimelineEntryResponseSchema),
    next: z
      .string()
      .nullable()
      .optional()
      .meta({ description: 'Pass as `before` for the next, older page; null at the end.' }),
  })
  .meta({ id: 'HostTimelinePageResponseDto' });
