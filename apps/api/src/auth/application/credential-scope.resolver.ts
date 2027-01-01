import { createHash } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { AppError, requestMemo } from '@oppenheimer/backend-core';
import { parseScopeString, toResourceScope } from '@oppenheimer/shared';
import {
  AUTH_FAILURE_LIMITER,
  CREDENTIAL_CUTOFF_REPOSITORY,
  CREDENTIAL_OWNER,
  CREDENTIAL_VERIFIER,
} from '../auth.di-tokens';
import type { CredentialCutoffRepositoryPort } from '../database/credential-cutoff.repository.port';
import type { AccountSelectingRequest } from '../domain/acting-account.types';
import { AuthErrors } from '../domain/auth.errors';
import { predatesCutoff } from '../domain/credential-cutoff.policy';
import {
  actorMatchesNamed,
  bearerIdentity,
  type PresentedCredential,
  presentedCredential,
} from '../domain/presented-credential.policy';
import {
  isHostCredential,
  type ScopeContext,
  type ScopedRequest,
} from '../domain/scope-context.types';
import type {
  CredentialVerifierPort,
  VerifiedSession,
} from '../infrastructure/credential-verifier.port';
import { AuthAccountMismatchError, AuthInvalidCredentialError } from './auth-errors.factory';
import type { AuthFailureLimiterPort } from './auth-failure-limiter.port';
import type { CredentialOwnerPort } from './credential-owner.port';
import type { CredentialResolverPort } from './credential-resolver.port';
import { CredentialResolverRegistry } from './credential-resolver.registry';
import type { CredentialScopePort } from './credential-scope.port';

/** `requestMemo` keys: the guards each ask, and share one answer per request. */
const CREDENTIAL_RESOLUTION = Symbol('oppenheimer.credentialResolution');
const SESSION_RESOLUTION = Symbol('oppenheimer.sessionResolution');
const RATE_LIMIT_KEY = Symbol('oppenheimer.rateLimitKey');

/**
 * What a request's credential resolved to. `session` is set when resolving it
 * already verified a Better Auth session (a session token presented as a
 * bearer), and left `undefined` when nothing was presented — the cookie is
 * then looked up only if someone asks for the session.
 */
interface Resolution {
  scope: ScopeContext | null;
  session?: VerifiedSession | null;
}

/**
 * Turns the credential on a request into a {@link ScopeContext}.
 *
 * The kernel knows the two kinds it issues: a browser session (cookie, or a
 * session token as bearer), with no scope context so the person's roles
 * govern; and an OAuth access token, verified by Better Auth's MCP plugin with
 * its granted scopes. Every other kind is a {@link CredentialResolverPort}
 * contribution, asked in registration order.
 *
 * A presented credential that cannot be resolved is rejected, not ignored: a
 * cookie beside it is never asked. Falling back to one would let a stale token
 * act with the browser session's full rights, and a made-up one open a new
 * rate-limit bucket for it. Each credential is verified once per request,
 * whoever asks (the scopes guard, `ApiAuthGuard`, a host guard); a session
 * token presented as a bearer is verified while ruling out an OAuth grant, and
 * that verdict is the session `ApiAuthGuard` authenticates with.
 */
@Injectable()
export class CredentialScopeResolver implements CredentialScopePort {
  constructor(
    private readonly registry: CredentialResolverRegistry,
    @Inject(CREDENTIAL_VERIFIER)
    private readonly credentials: CredentialVerifierPort,
    @Inject(CREDENTIAL_OWNER)
    private readonly owners: CredentialOwnerPort,
    @Inject(CREDENTIAL_CUTOFF_REPOSITORY)
    private readonly cutoffs: CredentialCutoffRepositoryPort,
    @Optional()
    @Inject(AUTH_FAILURE_LIMITER)
    private readonly failures?: AuthFailureLimiterPort,
  ) {}

  async resolve(request: ScopedRequest): Promise<ScopeContext | null> {
    return (await this.resolution(request)).scope;
  }

  async resolveSession(request: ScopedRequest): Promise<VerifiedSession | null> {
    const resolution = await this.resolution(request);
    if (resolution.scope) return null;
    if (resolution.session !== undefined) return resolution.session;
    const session = await requestMemo(request, SESSION_RESOLUTION, () =>
      this.credentials.verifySession(request.headers),
    );
    refuseAnotherAccount(request, { scope: null, session });
    return session;
  }

  rateLimitKey(request: ScopedRequest): Promise<string | null> {
    return requestMemo(request, RATE_LIMIT_KEY, () => this.deriveRateLimitKey(request));
  }

  private async deriveRateLimitKey(request: ScopedRequest): Promise<string | null> {
    const presented = presentedCredential(request.headers);
    if (!presented) {
      const cookie = await this.credentials.signedSessionCookie(request.headers);
      return cookie ? `session:${digest(cookie).slice(0, 32)}` : null;
    }

    if (this.contributionFor(presented.secret)?.singleUse) {
      const scope = await this.resolve(request).catch(() => null);
      return scope ? `cred:${scope.credentialId}` : null;
    }
    return this.credentialKeyOf(presented);
  }

  private resolution(request: ScopedRequest): Promise<Resolution> {
    return requestMemo(request, CREDENTIAL_RESOLUTION, () => this.doResolve(request));
  }

  private async doResolve(request: ScopedRequest): Promise<Resolution> {
    const presented = presentedCredential(request.headers);
    if (!presented) return { scope: null };

    try {
      const resolution = await this.resolvePresented(presented, request);
      refuseAnotherAccount(request, resolution);
      this.failures?.recordSuccess(
        this.contributionFor(presented.secret)?.singleUse && resolution.scope
          ? `cred:${resolution.scope.credentialId}`
          : this.credentialKeyOf(presented),
      );
      return resolution;
    } catch (error) {
      if (error instanceof AppError && error.code === AuthErrors.INVALID_CREDENTIAL.code) {
        this.failures?.recordFailure(request.ip ?? 'unknown');
      }
      throw error;
    }
  }

  private async resolvePresented(
    presented: PresentedCredential,
    request: ScopedRequest,
  ): Promise<Resolution> {
    // First contribution that claims the string owns the outcome: a resolver
    // that recognises and then refuses throws, and that refusal is the answer.
    const resolver = this.contributionFor(presented.secret);
    const resolution = resolver
      ? { scope: await resolver.resolve(presented.secret, request) }
      : await this.resolveOwnBearer(presented, request);
    await this.refuseIfIssuedBeforeCutoff(resolution.scope);
    return resolution;
  }

  /**
   * A password reset takes back every credential its account issued before it,
   * whichever module issued it: one whose chain began before the owner's
   * cutoff is refused as unusable (`TOKEN_003`). Read fresh on every request,
   * so it holds from the reset's commit, not from when the revocation it
   * staged on the outbox is delivered.
   */
  private async refuseIfIssuedBeforeCutoff(scope: ScopeContext | null): Promise<void> {
    if (!scope || isHostCredential(scope)) return;
    const cutoff = await this.cutoffs.findCutoff(scope.userId);
    if (cutoff.isSome() && predatesCutoff(scope.issuedAt, cutoff.unwrap())) {
      throw new AuthInvalidCredentialError();
    }
  }

  private contributionFor(presented: string): CredentialResolverPort | undefined {
    return this.registry.all().find((candidate) => candidate.recognises(presented));
  }

  /**
   * The rate-limit key of a presented secret: one bucket per secret, never the
   * secret, and one for a session token however its bearer writes it.
   */
  private credentialKeyOf({ secret }: PresentedCredential): string {
    const identity = this.contributionFor(secret) ? secret : bearerIdentity(secret);
    return `cred:${digest(identity).slice(0, 32)}`;
  }

  /** A credential of the kernel's own kinds, which only `Authorization: Bearer` carries. */
  private async resolveOwnBearer(
    presented: PresentedCredential,
    request: ScopedRequest,
  ): Promise<Resolution> {
    if (presented.header !== 'authorization') throw new AuthInvalidCredentialError();
    const grant = await this.credentials.verifyOAuthGrant(request.headers);

    // Not an OAuth access token. It may still be a session token presented as
    // a bearer credential (Better Auth's `bearer` plugin). Those carry no
    // scopes, so hand them back to the session path rather than rejecting them.
    //
    // OAuth is asked first on purpose. A session lookup that misses the cache
    // falls back to Postgres, so asking it first would add a query to every
    // OAuth request; this order costs a bearer session one grant miss instead.
    if (!grant) return { scope: null, session: await this.requireSession(request) };

    const { scopes } = parseScopeString(grant.scopes);

    return {
      scope: {
        kind: 'oauth',
        // The grant has no id of its own, so derive a stable one by digesting
        // the access token — never the token itself, which would put a live
        // secret into cache keys and logs.
        credentialId: `oauth:${digest(grant.accessToken).slice(0, 32)}`,
        userId: grant.userId,
        owner: await this.owners.requireActiveOwner(grant.userId),
        scopes,
        // OAuth grants are not organization-restricted: the consent screen
        // grants permissions, and the user's own memberships bound their reach.
        resourceScope: toResourceScope(null),
        expiresAt: grant.accessTokenExpiresAt ? new Date(grant.accessTokenExpiresAt) : null,
        issuedAt: new Date(grant.issuedAt),
        // The access token's expiry is the hour it is refreshed in, not the end
        // of the grant, and a grant is not confined to addresses: no bound.
        mintingBounds: { expiresAt: null, ipAllowlist: null },
      },
    };
  }

  /**
   * A bearer credential no contribution recognised and that is not an OAuth
   * grant is only acceptable as a session token. The session is kept: it is
   * the one `ApiAuthGuard` authenticates the request with. It is looked for
   * without the request's cookie: Better Auth skips a bearer it cannot verify
   * and would answer with the cookie's session.
   */
  private async requireSession(request: ScopedRequest): Promise<VerifiedSession> {
    const session = await this.credentials.verifySession({ ...request.headers, cookie: undefined });
    if (!session) throw new AuthInvalidCredentialError();
    return session;
  }
}

/**
 * SHA-256 of a secret, hex, used only to derive a stable id or bucket. The
 * digest is what goes into cache keys and logs; the secret itself never
 * leaves this function.
 */
// allow(repeated-function): it names buckets and cached entries and is stored nowhere, so it moves apart from the stored hashes.
function digest(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function actorOf({ scope, session }: Resolution): string | null | undefined {
  if (!scope) return session?.user.id;
  return isHostCredential(scope) ? null : scope.userId;
}

/**
 * A bearer credential is one account already, so an account header beside it
 * can only agree. A host acts for no user, so it agrees with none.
 */
function refuseAnotherAccount(
  request: ScopedRequest & AccountSelectingRequest,
  resolution: Resolution,
): void {
  const named = request.requestedAccount;
  if (named === undefined) return;
  if (!actorMatchesNamed(named, actorOf(resolution))) throw new AuthAccountMismatchError();
}
