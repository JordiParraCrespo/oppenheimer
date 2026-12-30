import { uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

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
export const hostRegistrationResponseSchema = z
  .object({
    hostId: uuidSchema.meta({ description: 'The host this machine now is.' }),
    accountId: uuidSchema.meta({
      description:
        'The account the host is paired with, its owner. The runner names the top level of its work folder by it.',
    }),
    fingerprint: z.string().meta({
      description: 'SHA-256 of the control plane’s Ed25519 public key, hex. The runner pins it.',
    }),
    channel: z
      .string()
      .optional()
      .meta({ description: 'The release channel this host follows.', example: 'stable' }),
    releaseBaseUrl: z.string().optional().meta({
      description: 'Where the runner fetches signed release artifacts from.',
      example: 'https://releases.oppenheimer.dev',
    }),
  })
  .meta({ id: 'HostRegistrationResponseDto' });
