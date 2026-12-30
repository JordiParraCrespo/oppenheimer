import { capabilitiesResponseSchema } from '@oppenheimer/api-contracts/health';
import { createZodDto } from 'nestjs-zod';

/**
 * The client-facing capabilities of this deployment, resolved from config once
 * at boot; `DeploymentCapabilities` says what `false` means.
 *
 * Deliberately a subset of the full registry: only `CLIENT_CAPABILITIES`, the
 * ones a client hides or shows UI for, belong on this public wire response. The
 * rest stay in the startup log and the in-process `CapabilitiesService`.
 */
export class CapabilitiesResponseDto extends createZodDto(capabilitiesResponseSchema) {}
