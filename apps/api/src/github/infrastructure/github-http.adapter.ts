import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CacheService } from '@oppenheimer/backend-cache';
import {
  AppError,
  fetchUpstream,
  loggedStack,
  type RefusalReader,
  UpstreamLimiter,
} from '@oppenheimer/backend-core';
import type { ErrorDefinition } from '@oppenheimer/backend-ddd';
import {
  GithubRateLimitedError,
  GithubUpstreamFailedError,
  githubErrorOf,
} from '../application/github-errors.factory';
import { GithubErrors } from '../domain/github.errors';
import { GITHUB_FETCH } from '../github.di-tokens';
import type { GithubListRead } from './github-app.port';
import type { GithubBucket } from './github-pulls.port';

/** GitHub's REST API version, pinned so a future default cannot move under us. */
const API_VERSION = '2022-11-28';
/** GitHub requires a User-Agent and refuses requests without one. */
const USER_AGENT = 'oppenheimer-control-plane';
/** A listing the picker is waiting on is worth failing fast rather than hanging. */
const REQUEST_TIMEOUT_MS = 10_000;
/** The largest answer read: a page of a hundred pull requests, each with its bodies and files, is well under it. */
const MAX_ANSWER_BYTES = 32 * 1024 * 1024;
const PAGE_SIZE = 100;

/**
 * GitHub's secondary limit starts at 100 concurrent requests across the App;
 * eight from each process leaves room for the other replicas. A queue page fans
 * out five reads per open pull request, so up to a hundred more may wait their
 * turn, for at most five seconds, before the page answers `GITHUB_015` instead
 * of hanging on GitHub's budget.
 */
const LIMITS = { maxInFlight: 8, maxQueued: 100, maxWaitMs: 5_000 };

/**
 * GitHub refuses a secondary-limit breach with a 403 that may carry no
 * rate-limit header; its sentence is the only tell.
 */
const SECONDARY_LIMIT = /secondary rate limit|rate limit exceeded|abuse detection/i;

/** What a refusal means at one call site, by status. */
export type StatusMap = Partial<Record<number, ErrorDefinition>>;

/** What the client needs of `fetch`, so a double can stand in for it. */
export type GithubFetch = typeof globalThis.fetch;

export interface GithubRequest {
  /** What GitHub counts this call against: what a rate-limit pause covers. */
  bucket: GithubBucket;
  /** Bearer credential. Absent for the OAuth exchange, which authenticates by body. */
  token?: string;
  method?: string;
  body?: unknown;
  accept?: string;
  /**
   * Statuses this call site has a specific answer for. A `401` is the caller's
   * to name (`unauthorized`): the App's credentials for the App adapter, the
   * person's grant for the pull-requests one. Anything else is `GITHUB_009`.
   */
  onStatus?: StatusMap;
  unauthorized: ErrorDefinition;
  /** Told when GitHub answers `401`, before the refusal is thrown; its own failure is only logged. */
  onUnauthorized?: () => Promise<void>;
}

/** One page of a list GitHub wraps in an object: its items, and how many it says there are in all. */
export interface GithubListPage<T> {
  items: T[] | undefined;
  total: number | undefined;
}

/**
 * The only thing in this module that sends a request to GitHub. Both adapters
 * call it, so there is one `request()` and every call takes the same path
 * through {@link UpstreamLimiter}: the pause checked inside the in-flight slot,
 * a refusal for rate answered as `GITHUB_015` (a 429 with `Retry-After`) before
 * any call site can read its 403 as a suspended installation, and a spent
 * budget pausing the bucket until GitHub's reset, on every replica.
 *
 * **Nothing here logs a token or reads a success body it does not return.** The
 * access-token endpoint answers with a live credential, and a log line is the
 * easiest place to leak one.
 */
@Injectable()
export class GithubHttp {
  private readonly logger = new Logger(GithubHttp.name);
  private readonly fetch: GithubFetch;
  private readonly limiter: UpstreamLimiter;

  constructor(
    private readonly configService: ConfigService,
    @Optional()
    @Inject(GITHUB_FETCH)
    fetchImpl?: GithubFetch,
    @Optional()
    cache?: CacheService,
  ) {
    this.fetch = fetchImpl ?? globalThis.fetch;
    this.limiter = new UpstreamLimiter('GitHub', GithubRateLimitedError, cache, LIMITS);
  }

  /**
   * GitHub's REST root, without a trailing slash. Configuration rather than a
   * constant since GitHub Enterprise Server serves the same API on somebody
   * else's host — and since an end-to-end run has to reach a stub to exercise a
   * path that needs a repository without registering an App.
   */
  get api(): string {
    return (
      this.configService.get<string>('githubApp.apiBaseUrl') ?? 'https://api.github.com'
    ).replace(/\/+$/, '');
  }

  /**
   * One request, with its failure folded onto the catalog. The credential
   * travels in the `Authorization` header and never in the URL, which is what
   * lets the log line and the problem document name the request at all.
   */
  async request<T>(
    url: string,
    options: GithubRequest,
  ): Promise<{ body: T; link: string | null; headers: Headers }> {
    let answer: { status: number; headers: Headers; text: string; errorBody: string | null };
    try {
      const { response, errorBody } = await this.limiter.exchange(
        options.bucket,
        () =>
          fetchUpstream(
            url,
            {
              method: options.method ?? 'GET',
              headers: {
                accept: options.accept ?? 'application/vnd.github+json',
                'x-github-api-version': API_VERSION,
                'user-agent': USER_AGENT,
                ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
                ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
              },
              body: options.body === undefined ? undefined : JSON.stringify(options.body),
            },
            {
              timeoutMs: REQUEST_TIMEOUT_MS,
              maxBytes: MAX_ANSWER_BYTES,
              fetch: this.fetch,
            },
          ),
        readSecondaryLimit,
      );
      const { status, headers } = response;
      answer = { status, headers, text: errorBody ?? (await response.text()), errorBody };
    } catch (error) {
      if (error instanceof AppError) throw error;
      // A timeout, a DNS failure, a reset, a body cut off or over the cap: there is
      // no whole answer, which is never a 4xx no matter what the call site expected.
      this.logger.warn(
        { message: 'GitHub could not be reached', url: pathOf(url) },
        loggedStack(error),
      );
      throw new GithubUpstreamFailedError({
        detail: 'GitHub could not be reached.',
        extensions: { upstreamStatus: null },
        cause: error,
      });
    }

    const { status, headers, text, errorBody } = answer;
    if (errorBody !== null) {
      this.logger.warn({
        message: 'GitHub rejected a request',
        url: pathOf(url),
        status,
        said: messageOf(errorBody),
      });
      if (status === 401 && options.onUnauthorized) {
        await options
          .onUnauthorized()
          .catch((error: unknown) =>
            this.logger.warn(
              { message: 'A refused GitHub credential could not be marked', url: pathOf(url) },
              loggedStack(error),
            ),
          );
      }
      const named =
        options.onStatus?.[status] ??
        (status === 401 ? options.unauthorized : GithubErrors.UPSTREAM_FAILED);
      throw githubErrorOf(named, {
        detail: 'GitHub answered this request with an error.',
        upstreamMessage: messageOf(errorBody),
        extensions: { upstreamStatus: status },
      });
    }

    return { body: parsed(text, status) as T, link: headers.get('link'), headers };
  }

  /**
   * Every page GitHub offers, up to `maxPages`. `Link` comes from upstream, so
   * the cap is what stops a malformed or self-referential header from looping.
   * With `enough`, it also stops once what `pick` kept reaches that many.
   * Either way `stoppedShort` says GitHub had another page.
   */
  async paginate<T>(
    url: string,
    options: GithubRequest,
    pick: (body: unknown) => T[],
    maxPages: number,
    enough = Number.POSITIVE_INFINITY,
  ): Promise<GithubListRead<T>> {
    const { items, next } = await this.walk(url, options, pick, maxPages, enough);
    return { items, stoppedShort: next !== undefined };
  }

  /**
   * The whole list or a refusal, for a reader that would take part of it for
   * all of it. `GITHUB_009` when `maxPages` did not reach its end, when GitHub
   * counts more than its pages gave, or when a page came without its list. Items
   * are counted by `id`: one that moved between two pages' reads repeats a
   * neighbour and is itself missed, with as many items as GitHub counts. A first
   * page that already counts past `maxPages` is refused there, so a list
   * that can never be read whole costs one request a try and not all of them.
   */
  async paginateWhole<T extends { id?: number }>(
    url: string,
    options: GithubRequest,
    read: (body: unknown) => GithubListPage<T>,
    maxPages: number,
  ): Promise<T[]> {
    let total = 0;
    const { items, next } = await this.walk(
      url,
      options,
      (body) => {
        const page = read(body);
        if (!Array.isArray(page.items)) throw this.incomplete(url, 'a page without its list');
        total = page.total ?? total;
        if (total > maxPages * PAGE_SIZE) {
          throw this.incomplete(url, `${total} items, more than are read`);
        }
        return page.items;
      },
      maxPages,
    );
    if (next) throw this.incomplete(url, `more than ${maxPages} pages`);
    const distinct = [...new Map(items.map((item) => [item.id ?? item, item])).values()];
    if (distinct.length < total) {
      throw this.incomplete(url, `${distinct.length} of ${total} items`);
    }
    return distinct;
  }

  /** Follows `Link` for at most `maxPages`; `next` is the page it stopped short of, if any. */
  private async walk<T>(
    url: string,
    options: GithubRequest,
    pick: (body: unknown) => T[],
    maxPages: number,
    enough = Number.POSITIVE_INFINITY,
  ): Promise<{ items: T[]; next: string | undefined }> {
    const items: T[] = [];
    let next: string | undefined = `${url}${url.includes('?') ? '&' : '?'}per_page=${PAGE_SIZE}`;
    for (let page = 0; page < maxPages && next && items.length < enough; page += 1) {
      const { body, link } = await this.request<unknown>(next, options);
      items.push(...pick(body));
      next = nextPageUrl(link);
    }
    return { items, next };
  }

  private incomplete(url: string, what: string): AppError {
    this.logger.warn({ message: 'GitHub did not give a whole list', url: pathOf(url), what });
    return new GithubUpstreamFailedError({
      detail: `GitHub did not give the whole list: ${what}.`,
      extensions: { upstreamStatus: 200 },
    });
  }
}

/** A 403 whose sentence names a secondary limit, which no header may say. */
const readSecondaryLimit: RefusalReader = (errorBody) => ({
  limited: SECONDARY_LIMIT.test(messageOf(errorBody) ?? ''),
});

/** A success's JSON, `{}` for none; one that will not parse is GitHub failing, not this API. */
function parsed(text: string, status: number): unknown {
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new GithubUpstreamFailedError({
      detail: 'GitHub answered with a body that is not JSON.',
      extensions: { upstreamStatus: status },
      cause: error,
    });
  }
}

/** GitHub's own sentence for a refusal. Never read from a successful response. */
function messageOf(errorBody: string): string | undefined {
  try {
    const body = JSON.parse(errorBody) as { message?: unknown };
    return typeof body.message === 'string' ? body.message : undefined;
  } catch {
    return undefined;
  }
}

/** `<https://api.github.com/…?page=2>; rel="next", <…>; rel="last"` */
function nextPageUrl(link: string | null): string | undefined {
  if (!link) return undefined;
  for (const part of link.split(',')) {
    const match = /<([^>]+)>\s*;\s*rel="next"/.exec(part.trim());
    if (match) return match[1];
  }
  return undefined;
}

/** The path alone, so a log line names the request without its query string. */
function pathOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}
