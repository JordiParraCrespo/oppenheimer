import {
  mintedPairingTokenResponseSchema,
  pairingTokenPageResponseSchema,
  pairingTokenResponseSchema,
  pairingTokenStatusResponseSchema,
} from '@oppenheimer/api-contracts/hosts';
import { createZodDto } from 'nestjs-zod';

export class PairingTokenResponseDto extends createZodDto(pairingTokenResponseSchema) {}

/**
 * Returned only by `POST /v1/hosts/pairing`. This is the single moment the
 * secret exists outside the caller's hands: it is embedded in the install
 * command and only its digest is stored, so nothing can recover it afterwards.
 * The command and the prompt come from deploy-owned configuration; why is on
 * `RunnerReleaseConfig`.
 */
export class MintedPairingTokenResponseDto extends createZodDto(mintedPairingTokenResponseSchema) {}

/**
 * `GET /v1/hosts/pairing/{id}`: the token, and the host it paired once a runner
 * has spent it. Add host polls this while it listens for the machine.
 */
export class PairingTokenStatusResponseDto extends createZodDto(pairingTokenStatusResponseSchema) {}

/** One page of a person’s pairing tokens, newest first. */
export class PairingTokenPageResponseDto extends createZodDto(pairingTokenPageResponseSchema) {}
