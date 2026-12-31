import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { listPageMetaSchema, pageSchema } from '../common/index.js';
import { hostResponseSchema } from './host.response.schema.js';

export const pairingTokenResponseSchema = z
  .object({
    id: uuidSchema,
    name: z.string().meta({
      description: 'The name the machine will adopt when it registers with this token.',
      example: 'Dev box',
    }),
    prefix: z.string().meta({
      description: 'Non-secret display prefix. The secret is shown once, in the install command.',
      example: 'opr_reg_a1b2c3',
    }),
    createdFromIp: z.string().nullable().optional().meta({
      description:
        'Where the token was minted from. Behind a proxy this is the real client only once TRUST_PROXY names the hop count. Null when the address was not known.',
    }),
    redeemedFromIp: z.string().nullable().optional().meta({
      description:
        'Where it was spent from — a different fact from where it was minted. Null until it is spent, and when the address was not known.',
    }),
    expiresAt: instantSchema,
    revokedAt: instantSchema
      .nullable()
      .optional()
      .meta({ description: 'When it was revoked; null while it is not.' }),
    redeemedAt: instantSchema
      .nullable()
      .optional()
      .meta({ description: 'When it was spent; null until it is.' }),
    redeemedHostId: uuidSchema
      .nullable()
      .optional()
      .meta({ description: 'The host this token created. Null until it is spent.' }),
    createdAt: instantSchema,
  })
  .meta({ id: 'PairingTokenResponseDto' });

/**
 * Returned only by `POST /v1/hosts/pairing`. This is the single moment the
 * secret exists outside the caller's hands: it is embedded in the install
 * command and only its digest is stored, so nothing can recover it afterwards.
 * The command and the prompt come from deploy-owned configuration; why is on
 * `RunnerReleaseConfig`.
 */
export const mintedPairingTokenResponseSchema = pairingTokenResponseSchema
  .extend({
    installCommand: z.string().meta({
      description: 'The one-line command that installs and registers the runner on the machine.',
      example:
        "curl --proto '=https' --tlsv1.2 -fsSL https://get.oppenheimer.dev/install.sh | OPPENHEIMER_REGISTRATION_TOKEN=opr_reg_… sh -s -- --url https://app.oppenheimer.dev",
    }),
    installScriptSha256: z.string().nullable().optional().meta({
      description:
        'SHA-256 of the installer the command downloads, hex, for anyone who reads the script before running it. Null when the deployment did not publish one.',
    }),
    agentPrompt: z.string().meta({
      description:
        'The same instruction phrased for a coding agent already running on the machine, for someone who would rather paste it there.',
    }),
  })
  .meta({ id: 'MintedPairingTokenResponseDto' });

/**
 * `GET /v1/hosts/pairing/{id}`: the token, and the host it paired once a runner
 * has spent it. Add host polls this while it listens for the machine.
 */
export const pairingTokenStatusResponseSchema = pairingTokenResponseSchema
  .extend({
    host: hostResponseSchema.nullable().optional().meta({
      description:
        'The host this token paired, as the hosts list shows it. Null until a runner spends the token.',
    }),
  })
  .meta({ id: 'PairingTokenStatusResponseDto' });

/** One page of a person’s pairing tokens, newest first. */
export const pairingTokenPageResponseSchema = pageSchema(
  pairingTokenResponseSchema,
  listPageMetaSchema,
).meta({ id: 'PairingTokenPageResponseDto' });
