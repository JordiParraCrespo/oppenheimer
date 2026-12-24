import { ConfigService } from '@nestjs/config';
import { AppError } from '../../errors/app.error';
import { fetchUpstream } from '../upstream-fetch';
import type { UpstreamLimiter } from '../upstream-limiter';
import { jsonOf } from './google-json';
import {
  GOOGLE_PROJECT_BUCKET,
  type GoogleBucket,
  type GoogleQuota,
  readQuotaRefusal,
} from './google-quota';

/** What the token endpoint gave for an authorization code. */
export interface GoogleCodeGrant {
  refreshToken: string | null;
  /** The ID token, unparsed: the caller reads the account it names. */
  idToken: unknown;
  scopes: string[];
}

/** An access token minted from a refresh token, never kept beyond one call. */
export interface GoogleAccessToken {
  accessToken: string;
  /** Present when the grant holds `openid`. */
  idToken: unknown;
}

/** Google's answer, read whole: a refusal's body is `errorBody` and any other's is `body`. */
export interface GoogleAnswer {
  status: number;
  body: string;
  errorBody: string | null;
}

export interface GoogleOAuthClientOptions {
  /**
   * The config section holding `googleAuthUrl` and `googleOauthBaseUrl`
   * (`calendar`, `mail`): each grant points at Google through its own.
   */
  configPrefix: string;
  /** The console path Google redirects to, under `app.frontendUrl`. */
  redirectPath: string;
  /** The integration's one limiter, which owns its rate-limit code. */
  limiter: UpstreamLimiter;
  /** The whole of one call, its body included. */
  timeoutMs: number;
  /** The largest answer the integration's calls read. */
  maxBytes: number;
  /** The message of a provider error when Google could not be reached and said nothing. */
  unreachableMessage: string;
  /** The integration's own errors: a grant that is gone, and any other fault. */
  errors: {
    grantRevoked: (message: string) => Error;
    /** `cause` is what kept Google from answering, when it was not an answer. */
    provider: (message: string, cause?: unknown) => Error;
  };
}

/**
 * A grant of Google's, through the same OAuth client as Google sign-in
 * (`oauth.google.*`): the consent URL, the code exchange, access tokens from a
 * refresh token, revocation, and every other call the integration makes to
 * Google with them. Every call goes through the integration's
 * {@link UpstreamLimiter}, a refusal pausing whichever bucket Google named; its
 * rate-limit problem passes through as is, and anything else that kept Google
 * from answering is the integration's provider error.
 */
export class GoogleOAuthClient {
  constructor(
    private readonly configService: ConfigService,
    private readonly options: GoogleOAuthClientOptions,
  ) {}

  isConfigured(): boolean {
    return Boolean(this.clientId && this.clientSecret);
  }

  /** The consent screen for `scope`, offline, letting the person pick any account. */
  authorizationUrl(scope: string, state: string, loginHint?: string): string {
    const url = new URL(this.config('googleAuthUrl'));
    url.searchParams.set('client_id', this.clientId ?? '');
    url.searchParams.set('redirect_uri', this.redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', `openid email ${scope}`);
    url.searchParams.set('access_type', 'offline');
    // `select_account`: a second account can be chosen, not the one signed in.
    url.searchParams.set('prompt', 'consent select_account');
    if (loginHint) url.searchParams.set('login_hint', loginHint);
    url.searchParams.set('include_granted_scopes', 'true');
    url.searchParams.set('state', state);
    return url.toString();
  }

  /** Spends an authorization code; it counts against the project alone, as no account is known yet. */
  async exchangeCode(code: string): Promise<GoogleCodeGrant> {
    const body = await this.token(
      { code, redirect_uri: this.redirectUri, grant_type: 'authorization_code' },
      [GOOGLE_PROJECT_BUCKET],
    );
    return {
      refreshToken: typeof body.refresh_token === 'string' ? body.refresh_token : null,
      idToken: body.id_token,
      scopes: typeof body.scope === 'string' ? body.scope.split(' ') : [],
    };
  }

  async accessToken(refreshToken: string, buckets: GoogleBucket[]): Promise<GoogleAccessToken> {
    const token = await this.token(
      { refresh_token: refreshToken, grant_type: 'refresh_token' },
      buckets,
    );
    if (typeof token.access_token !== 'string') {
      throw this.options.errors.provider('Google returned no access token');
    }
    return { accessToken: token.access_token, idToken: token.id_token };
  }

  /** Revokes the grant at Google; a failure is swallowed, since the grant is dropped either way. */
  async revoke(refreshToken: string, buckets: GoogleBucket[]): Promise<void> {
    const url = new URL(`${this.config('googleOauthBaseUrl')}/revoke`);
    url.searchParams.set('token', refreshToken);
    await this.fetch(url, { method: 'POST' }, buckets).catch(() => undefined);
  }

  /**
   * Every call to Google, through the limiter. `buckets[0]` is the one a
   * per-person refusal pauses. `units` is what the call costs of the API's
   * quota, which the limiter's budget spends; the OAuth endpoints count
   * nothing against an API's quota, so they spend 0.
   */
  async fetch(
    url: URL,
    init: Omit<RequestInit, 'signal'>,
    buckets: GoogleBucket[],
    quota: GoogleQuota = 'either',
    units = 0,
  ): Promise<GoogleAnswer> {
    const { limiter, timeoutMs, maxBytes } = this.options;
    try {
      const { response, errorBody } = await limiter.exchange(
        buckets,
        () => fetchUpstream(url, init, { timeoutMs, maxBytes }),
        readQuotaRefusal(buckets[0], quota),
        units,
      );
      const body = errorBody === null ? await response.text() : '';
      return { status: response.status, body, errorBody };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw this.options.errors.provider(
        error instanceof Error ? error.message : this.options.unreachableMessage,
        error,
      );
    }
  }

  /** Google's token endpoint. `invalid_grant` is a grant that is gone, not a fault. */
  private async token(
    fields: Record<string, string>,
    buckets: GoogleBucket[],
  ): Promise<Record<string, unknown>> {
    const { status, body, errorBody } = await this.fetch(
      new URL(`${this.config('googleOauthBaseUrl')}/token`),
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: this.clientId ?? '',
          client_secret: this.clientSecret ?? '',
          ...fields,
        }).toString(),
      },
      buckets,
    );
    if (errorBody !== null) {
      if (jsonOf(errorBody).error === 'invalid_grant') {
        throw this.options.errors.grantRevoked('invalid_grant');
      }
      throw this.options.errors.provider(`Google token endpoint answered ${status}`);
    }
    return jsonOf(body);
  }

  private config(key: 'googleAuthUrl' | 'googleOauthBaseUrl'): string {
    return this.configService.getOrThrow<string>(`${this.options.configPrefix}.${key}`);
  }

  private get clientId(): string | undefined {
    return this.configService.get<string>('oauth.google.clientId') || undefined;
  }

  private get clientSecret(): string | undefined {
    return this.configService.get<string>('oauth.google.clientSecret') || undefined;
  }

  private get redirectUri(): string {
    return `${this.configService.getOrThrow<string>('app.frontendUrl')}${this.options.redirectPath}`;
  }
}
