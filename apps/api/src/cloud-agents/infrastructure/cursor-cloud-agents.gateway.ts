import { createHash } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type CacheKey, CacheService, cacheKey } from '@oppenheimer/backend-cache';
import {
  AppError,
  Duration,
  fetchUpstream,
  type RefusalReader,
  UpstreamLimiter,
} from '@oppenheimer/backend-core';
import {
  CloudAgentAgentBusyError,
  CloudAgentKeyRefusedError,
  CloudAgentProviderUnavailableError,
  CloudAgentRateLimitedError,
  CloudAgentRequestRefusedError,
} from '../application/cloud-agent-errors.factory';
import type {
  CloudAgentRepositoryListing,
  CloudAgentRunState,
} from '../application/cloud-agent-provider.port';
import type {
  CursorAccess,
  CursorAgentRun,
  CursorCloudAgentsPort,
  CursorKeyOwner,
  CursorLaunch,
  CursorModel,
} from './cursor-cloud-agents.port';
import { cursorRunState, errorOf, recordOf, stringOf } from './cursor-cloud-agents.util';

const TIMEOUT_MS = 30_000;
/** The largest answer read: a person's repositories, thousands of URLs, are well under it. */
const MAX_ANSWER_BYTES = 16 * 1024 * 1024;
/**
 * A session's read and a list's three syncs a person, and a launch now and
 * then: eight in flight per process is plenty, and a burst past forty
 * waiting answers `CLOUD_AGENTS_007` rather than hanging the console.
 */
const LIMITS = { maxInFlight: 8, maxQueued: 40, maxWaitMs: 5_000 };
const MODELS_TTL_SECONDS = Duration.hours(1).toSeconds();
/** Cursor allows one repository listing a minute and thirty an hour per person. */
const REPOSITORIES_TTL_SECONDS = Duration.minutes(10).toSeconds();

/**
 * Cursor's Cloud Agents API, v1 (`https://cursor.com/docs/cloud-agent/api/endpoints`),
 * on a person's own key as Basic auth (the key as user, no password).
 *
 * The rate-limit budget:
 *
 * - **What is counted.** Calls per person: a user key's calls count against
 *   its Cursor user, so the bucket is `user:<id>` (from `GET /v1/me`, kept on
 *   the credential), and a key that names no person is bucketed by a digest
 *   of the key. Every call carries its one bucket.
 * - **The windows.** Cursor's overview gives a default of 20 calls a minute
 *   per key; `GET /v1/repositories` is 1 a minute and 30 an hour per user.
 *   Neither sends a remaining-calls header today.
 * - **How it says stop.** `429` with `{ "error": { "code":
 *   "rate_limit_exceeded" } }`, a `Retry-After` when it sends one; the
 *   limiter pauses the bucket and answers `CLOUD_AGENTS_007`.
 * - **What a screen costs.** The sessions list asks about three working
 *   cloud sessions at most once in thirty seconds, and a session read on its
 *   own once in ten (`sessions/domain/cloud/cloud-session-sync.policy.ts`): about
 *   eighteen calls a minute at worst. Models are cached an hour and
 *   repositories ten minutes per bucket, so the composer's pickers cost
 *   nothing after their first opening.
 */
@Injectable()
export class CursorCloudAgentsGateway implements CursorCloudAgentsPort {
  private readonly limiter: UpstreamLimiter;

  constructor(
    private readonly configService: ConfigService,
    @Optional() private readonly cache?: CacheService,
  ) {
    this.limiter = new UpstreamLimiter('Cursor', CloudAgentRateLimitedError, cache, LIMITS);
  }

  async me(apiKey: string): Promise<CursorKeyOwner> {
    const body = await this.call({ apiKey, bucket: keyBucket(apiKey) }, 'GET', '/v1/me');
    const userId = body.userId;
    return {
      keyName: stringOf(body.apiKeyName) ?? 'Cursor API key',
      userId: typeof userId === 'number' || typeof userId === 'string' ? String(userId) : null,
      email: stringOf(body.userEmail),
    };
  }

  async launch(access: CursorAccess, launch: CursorLaunch): Promise<CursorAgentRun> {
    const wanted = agentIdOf(launch.agentId);
    const body = await this.call(access, 'POST', '/v1/agents', {
      agentId: wanted,
      prompt: { text: launch.prompt },
      ...(launch.model ? { model: { id: launch.model } } : {}),
      repos: [
        {
          url: launch.repositoryUrl,
          ...(launch.startingRef ? { startingRef: launch.startingRef } : {}),
        },
      ],
      // The session's branch is the product's; a pull request is opened from it there.
      autoCreatePR: false,
    }).catch((error: unknown) => {
      if (error instanceof AppError && error.extensions.upstreamCode === 'agent_id_conflict') {
        return this.launched(access, wanted);
      }
      throw error;
    });
    return agentRunOf(body, launch.prompt.slice(0, 80));
  }

  async find(access: CursorAccess, launchId: string): Promise<CursorAgentRun | null> {
    const agentId = agentIdOf(launchId);
    try {
      return agentRunOf(await this.launched(access, agentId), agentId);
    } catch (error) {
      // Cursor's own "no such agent" only: any other failure says nothing about it.
      if (error instanceof AppError && error.extensions.upstreamCode === 'agent_not_found') {
        return null;
      }
      throw error;
    }
  }

  /**
   * The agent an earlier launch under this id started, its answer lost on the
   * way: Cursor refuses a second one with `409 agent_id_conflict`, and answers
   * `404 agent_not_found` when there is none. Read in the shape a launch answers.
   */
  private async launched(access: CursorAccess, agentId: string): Promise<Record<string, unknown>> {
    const path = `/v1/agents/${encodeURIComponent(agentId)}`;
    const agent = await this.call(access, 'GET', path);
    const runId = stringOf(agent.latestRunId);
    if (!runId) return { agent };
    return {
      agent,
      run: await this.call(access, 'GET', `${path}/runs/${encodeURIComponent(runId)}`),
    };
  }

  async read(access: CursorAccess, agentId: string, runId: string): Promise<CloudAgentRunState> {
    const body = await this.call(
      access,
      'GET',
      `/v1/agents/${encodeURIComponent(agentId)}/runs/${encodeURIComponent(runId)}`,
    );
    return cursorRunState(body, runId);
  }

  async followUp(
    access: CursorAccess,
    agentId: string,
    prompt: string,
  ): Promise<CloudAgentRunState> {
    const body = await this.call(access, 'POST', `/v1/agents/${encodeURIComponent(agentId)}/runs`, {
      prompt: { text: prompt },
    });
    const run = recordOf(body.run);
    const runId = stringOf(run.id);
    if (!runId) {
      throw new CloudAgentProviderUnavailableError({
        detail: 'Cursor answered a follow-up with no run id',
      });
    }
    return cursorRunState(run, runId);
  }

  models(access: CursorAccess): Promise<CursorModel[]> {
    return this.cached(
      cacheKey<CursorModel[]>('cloud-agents:cursor:models', access.bucket),
      MODELS_TTL_SECONDS,
      async () => {
        const body = await this.call(access, 'GET', '/v1/models');
        const items = Array.isArray(body.items) ? body.items : [];
        return items.flatMap((item): CursorModel[] => {
          const row = recordOf(item);
          const id = stringOf(row.id);
          // `default` is Cursor's own pick ("Auto"): a launch names no model for it.
          if (!id || id === 'default') return [];
          return [{ id, label: stringOf(row.displayName) ?? id }];
        });
      },
    );
  }

  /**
   * One call and no walk, at one call a minute. The listing is not known to be
   * paged; a `nextCursor`, as Cursor's other lists send, would say it is.
   */
  repositories(access: CursorAccess): Promise<CloudAgentRepositoryListing> {
    return this.cached(
      cacheKey<CloudAgentRepositoryListing>('cloud-agents:cursor:repository-list', access.bucket),
      REPOSITORIES_TTL_SECONDS,
      async () => {
        const body = await this.call(access, 'GET', '/v1/repositories');
        const items = Array.isArray(body.items) ? body.items : [];
        const urls = items.flatMap((item) => {
          const url = stringOf(recordOf(item).url);
          return url ? [url] : [];
        });
        return { urls, stoppedShort: stringOf(body.nextCursor) !== null };
      },
    );
  }

  private cached<T>(key: CacheKey<T>, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
    return this.cache ? this.cache.getOrSet(key, ttlSeconds, load) : load();
  }

  /**
   * Every call to Cursor, through the limiter: its rate-limit problem
   * passes through as is, and every other refusal is mapped onto the
   * module's catalog with Cursor's own words as the detail.
   */
  private async call(
    access: CursorAccess,
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
  ): Promise<Record<string, unknown>> {
    let status: number;
    let text: string;
    try {
      const { response, errorBody } = await this.limiter.exchange(
        access.bucket,
        () =>
          fetchUpstream(
            `${this.baseUrl}${path}`,
            {
              method,
              headers: {
                authorization: `Basic ${Buffer.from(`${access.apiKey}:`).toString('base64')}`,
                accept: 'application/json',
                'user-agent': 'Oppenheimer',
                ...(body === undefined ? {} : { 'content-type': 'application/json' }),
              },
              body: body === undefined ? undefined : JSON.stringify(body),
            },
            { timeoutMs: TIMEOUT_MS, maxBytes: MAX_ANSWER_BYTES },
          ),
        readRateRefusal,
      );
      status = response.status;
      if (errorBody !== null) throw refusalOf(status, errorBody);
      text = await response.text();
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new CloudAgentProviderUnavailableError({
        detail: 'Cursor could not be reached',
        cause: error,
      });
    }
    if (!text) return {};
    try {
      return recordOf(JSON.parse(text));
    } catch (error) {
      throw new CloudAgentProviderUnavailableError({
        detail: `Cursor answered ${status} with a body that is not JSON`,
        cause: error,
      });
    }
  }

  private get baseUrl(): string {
    return this.configService.getOrThrow<string>('cloudAgents.cursorApiUrl').replace(/\/+$/, '');
  }
}

/** Cursor's id for the agent a launch under our id starts. */
function agentIdOf(launchId: string): string {
  return `bc-${launchId}`;
}

/** An agent and its run, as a launch answers them. */
function agentRunOf(body: Record<string, unknown>, unnamed: string): CursorAgentRun {
  const agent = recordOf(body.agent);
  const run = recordOf(body.run);
  const agentId = stringOf(agent.id);
  const runId = stringOf(run.id) ?? stringOf(agent.latestRunId);
  if (!agentId || !runId) {
    throw new CloudAgentProviderUnavailableError({
      detail: 'Cursor answered a launch with no agent or run id',
    });
  }
  return {
    agentId,
    name: stringOf(agent.name) ?? unnamed,
    url: stringOf(agent.url),
    ...cursorRunState(run, runId),
  };
}

/** The bucket of a key whose owner is not known yet: a digest, never the key. */
export function keyBucket(apiKey: string): string {
  return `key:${createHash('sha256').update(apiKey).digest('hex').slice(0, 16)}`;
}

const readRateRefusal: RefusalReader = (errorBody) => ({
  limited: errorOf(errorBody).code === 'rate_limit_exceeded',
});

/**
 * Statuses where Cursor understood the request and declined it (402 and
 * `usage_limit_exceeded`: the person's Cursor plan is out of usage).
 */
const REQUEST_REFUSED_STATUSES: ReadonlySet<number> = new Set([400, 402, 403, 409, 422]);

/** Cursor's refusal, in the words the console acts on. */
function refusalOf(status: number, errorBody: string): AppError {
  const { code, message } = errorOf(errorBody);
  const detail = message ? `Cursor: ${message}` : `Cursor answered ${status}`;
  const extensions = code ? { upstreamCode: code } : undefined;
  // Checked before the generic 409: the agent is on a run, which is a wait.
  if (code === 'agent_busy') {
    return new CloudAgentAgentBusyError({ detail, extensions });
  }
  if (status === 401 || code === 'key_not_supported') {
    return new CloudAgentKeyRefusedError({ detail, extensions });
  }
  if (REQUEST_REFUSED_STATUSES.has(status)) {
    return new CloudAgentRequestRefusedError({ detail, extensions });
  }
  return new CloudAgentProviderUnavailableError({ detail, extensions });
}
