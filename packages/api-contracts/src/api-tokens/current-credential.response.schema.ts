import { SCOPES } from '@oppenheimer/shared';
import { instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

const PERSON_CREDENTIAL_KINDS = ['session', 'api-token', 'oauth'] as const;

export const currentCredentialResponseSchema = z
  .object({
    /**
     * Typed `string` because credential kinds are contributed to the auth kernel
     * by the modules that own them: the enum below is the set this route can
     * answer (a host's credential never reaches it), and a module adding a
     * person's kind adds itself to it.
     */
    kind: z.string().meta({
      description: 'How the caller authenticated.',
      enum: [...PERSON_CREDENTIAL_KINDS],
    }),
    userId: z.string(),
    email: z.string(),
    grantedScopes: z.array(z.enum(SCOPES)).nullable().meta({
      description:
        'Scopes the credential carries. Null for a browser session, which is not scope-restricted.',
    }),
    effectiveScopes: z.array(z.enum(SCOPES)).meta({
      description:
        'What the credential can actually do: its scopes intersected with the owner’s current roles.',
    }),
    organizationIds: z.array(z.string()).nullable().meta({
      description: 'Organizations the credential is restricted to, or null when unrestricted.',
    }),
    expiresAt: instantSchema.nullable().meta({
      description:
        'When the credential stops working; null for a browser session, and for a token that never expires.',
    }),
  })
  .meta({ id: 'CurrentCredentialResponseDto' });
