import {
  hostMachineResponseSchema,
  hostNetworkResponseSchema,
  hostTimelineEntryResponseSchema,
  hostTimelinePageResponseSchema,
  hostVitalsResponseSchema,
} from '@oppenheimer/api-contracts/hosts';
import { createZodDto } from 'nestjs-zod';

/** What the machine is: `host_inventory`, as the host row shows it. */
export class HostMachineResponseDto extends createZodDto(hostMachineResponseSchema) {}

/** Its last live numbers: `host_presence`. */
export class HostVitalsResponseDto extends createZodDto(hostVitalsResponseSchema) {}

/**
 * Where the host's current (or last) link came from: the public address the
 * control plane saw, and what DB-IP Lite says about it. Geography requires
 * attribution: "IP geolocation by DB-IP".
 */
export class HostNetworkResponseDto extends createZodDto(hostNetworkResponseSchema) {}

export class HostTimelineEntryResponseDto extends createZodDto(hostTimelineEntryResponseSchema) {}

export class HostTimelinePageResponseDto extends createZodDto(hostTimelinePageResponseSchema) {}
