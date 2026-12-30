import { hostRegistrationResponseSchema } from '@oppenheimer/api-contracts/hosts';
import { createZodDto } from 'nestjs-zod';

/**
 * What `POST /hosts/register` answers — the runner's `RegisterResponse`
 * (`apps/runner/internal/pairing/app/ports.go`), field for field.
 *
 * `fingerprint` is the **control plane's** key, not the host's: the runner pins
 * it at registration and refuses to speak to anything that cannot present it
 * afterwards, so a server answering at the same address cannot pose as the
 * control plane. The host's own fingerprint is something it computes locally
 * and never needs told.
 */
export class HostRegistrationResponseDto extends createZodDto(hostRegistrationResponseSchema) {}
