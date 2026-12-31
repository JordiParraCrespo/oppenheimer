import { Injectable } from '@nestjs/common';
import type { UserCredentialContext } from '../../auth/domain/scope-context.types';
import { credentialKindOf } from '../domain/calling-credential.policy';
import type { CurrentCredentialScopes } from '../queries/find-current-credential/find-current-credential.query-handler';
import type { CurrentCredentialResponseDto } from './current-credential.response.dto';

/** The calling credential as `GET /me/credential` describes it. */
@Injectable()
export class CurrentCredentialResponseMapper {
  toResponse(
    user: { id: string; email: string },
    credential: UserCredentialContext | null,
    { grantedScopes, effectiveScopes }: CurrentCredentialScopes,
  ): CurrentCredentialResponseDto {
    return {
      kind: credentialKindOf(credential),
      userId: user.id,
      email: user.email,
      grantedScopes,
      effectiveScopes,
      organizationIds: credential?.resourceScope.organizationIds ?? null,
      expiresAt: credential?.expiresAt?.toISOString() ?? null,
    };
  }
}
