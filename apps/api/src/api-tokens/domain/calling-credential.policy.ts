import type { ScopeContext, UserCredentialContext } from '../../auth/domain/scope-context.types';
import { isHostCredential } from '../../auth/domain/scope-context.types';

/**
 * The credential a person called with; null for a browser session. A host's
 * assertion has no person behind it, and `ApiAuthGuard` refuses it before any
 * route that describes a credential runs.
 */
export function personalCredentialOf(context: ScopeContext | null): UserCredentialContext | null {
  return isHostCredential(context) ? null : context;
}

/** What a caller is told it called with: the credential's own kind, or `session` for a browser's. */
export function credentialKindOf(credential: UserCredentialContext | null): string {
  return credential?.kind ?? 'session';
}
