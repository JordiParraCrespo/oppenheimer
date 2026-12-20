import { Injectable, Optional } from '@nestjs/common';
import { CacheService } from '@oppenheimer/backend-cache';
import { AppError, type RefusalReader, UpstreamLimiter } from '@oppenheimer/backend-core';
import {
  BOT_SKILL_PACKAGE_BYTES_MAX,
  BOT_SKILL_PACKAGE_FILE_BYTES_MAX,
  BOT_SKILL_PACKAGE_FILES_MAX,
} from '@oppenheimer/shared';
import type { SkillPackageEntry } from '../domain/bot-skill-package.policy';
import { BotErrors } from '../domain/bots.errors';
import type { GithubFolderAddress } from '../domain/installed-skill.types';
import type { GithubSkillFolderRead, GithubSkillSourcePort } from './skill-source.port';

const API = 'https://api.github.com';
const RAW = 'https://raw.githubusercontent.com';
const TIMEOUT_MS = 15_000;
/** One read is two API calls and a download per file, at most fifty. */
const LIMITS = { maxInFlight: 8, maxQueued: 60, maxWaitMs: 10_000 };
const SYMLINK_MODE = '120000';
const COMMIT = /^[0-9a-f]{40}$/;

/**
 * Public GitHub folders, read anonymously: a skill's files at one commit.
 *
 * The rate-limit budget:
 *
 * - **What is counted.** Anonymous REST calls count against the API
 *   server's address, so every call shares one bucket, `anonymous`.
 *   Downloads from `raw.githubusercontent.com` are not REST calls and are
 *   not counted against it; they share a bucket of their own, `raw`.
 * - **The windows.** 60 REST calls an hour an address
 *   (`docs.github.com/rest/using-the-rest-api/rate-limits-for-the-rest-api`);
 *   GitHub sends `x-ratelimit-remaining` and `x-ratelimit-reset`, which the
 *   limiter reads, pausing the bucket at zero until the reset.
 * - **How it says stop.** `403` or `429` with those headers at zero, or a
 *   body that says "rate limit"; the limiter pauses the bucket and answers
 *   `BOTS_060`.
 * - **What one read costs.** Two REST calls (the commit, then the folder's
 *   tree) and one download per file: a preview and its install are four, so
 *   the anonymous hour holds fifteen installs. Only a person's preview or
 *   install reads; nothing reads on a schedule.
 *
 * A private repository answers 404 here, the same as a missing one; reading
 * through the workspace's GitHub App installation is a later slice.
 */
@Injectable()
export class GithubSkillSourceGateway implements GithubSkillSourcePort {
  private readonly limiter: UpstreamLimiter;

  constructor(@Optional() cache?: CacheService) {
    this.limiter = new UpstreamLimiter(
      'GitHub',
      BotErrors.SKILL_SOURCE_RATE_LIMITED,
      cache,
      LIMITS,
    );
  }

  async readFolder(
    address: GithubFolderAddress,
    revision?: string,
  ): Promise<GithubSkillFolderRead> {
    const repo = `${encodeURIComponent(address.owner)}/${encodeURIComponent(address.repo)}`;
    const commit = revision ?? (await this.commitOf(repo, address.ref ?? 'HEAD'));
    const treeRef = address.path ? `${commit}:${address.path}` : commit;
    const tree = await this.json(
      'anonymous',
      `${API}/repos/${repo}/git/trees/${encodeURIComponent(treeRef)}?recursive=1`,
    );
    if (tree.truncated === true) {
      return {
        ok: false,
        revision: commit,
        refusal: {
          reason: 'too-many-files',
          count: BOT_SKILL_PACKAGE_FILES_MAX + 1,
          max: BOT_SKILL_PACKAGE_FILES_MAX,
        },
      };
    }
    const items = (Array.isArray(tree.tree) ? tree.tree : []).map(treeItemOf).filter(isPresent);
    const files = items.filter((item) => item.type === 'blob');
    const refusal = listingRefusal(files);
    if (refusal) return { ok: false, revision: commit, refusal };
    if (items.some((item) => item.type === 'commit')) {
      const submodule = items.find((item) => item.type === 'commit');
      return {
        ok: false,
        revision: commit,
        refusal: { reason: 'unsafe-path', path: submodule?.path ?? '' },
      };
    }

    const entries: SkillPackageEntry[] = await Promise.all(
      files.map(async (file): Promise<SkillPackageEntry> => {
        if (file.mode === SYMLINK_MODE) {
          return { path: file.path, bytes: new Uint8Array(), symlink: true };
        }
        const where = `${address.path}/${file.path}`
          .split('/')
          .filter(Boolean)
          .map(encodeURIComponent)
          .join('/');
        const bytes = await this.bytes(`${RAW}/${repo}/${commit}/${where}`);
        return { path: file.path, bytes, symlink: false };
      }),
    );
    return { ok: true, revision: commit, entries };
  }

  private async commitOf(repo: string, ref: string): Promise<string> {
    const body = await this.json(
      'anonymous',
      `${API}/repos/${repo}/commits/${encodeURIComponent(ref)}`,
    );
    const sha = typeof body.sha === 'string' ? body.sha : '';
    if (!COMMIT.test(sha)) {
      throw new AppError(BotErrors.SKILL_SOURCE_UNAVAILABLE, {
        detail: 'GitHub answered a commit with no sha',
      });
    }
    return sha;
  }

  private async json(bucket: string, url: string): Promise<Record<string, unknown>> {
    const response = await this.send(bucket, url, 'application/vnd.github+json');
    try {
      const body: unknown = JSON.parse(new TextDecoder().decode(response));
      return body && typeof body === 'object' && !Array.isArray(body)
        ? (body as Record<string, unknown>)
        : {};
    } catch {
      throw new AppError(BotErrors.SKILL_SOURCE_UNAVAILABLE, {
        detail: 'GitHub answered with a body that is not JSON',
      });
    }
  }

  private async bytes(url: string): Promise<Uint8Array> {
    return this.send('raw', url, '*/*');
  }

  /** Every call to GitHub, through the limiter; 404 and 422 mean the folder is not there. */
  private async send(bucket: string, url: string, accept: string): Promise<Uint8Array> {
    let exchanged: { response: Response; errorBody: string | null };
    try {
      exchanged = await this.limiter.exchange(
        bucket,
        () =>
          fetch(url, {
            headers: {
              accept,
              'user-agent': 'Oppenheimer',
              'x-github-api-version': '2022-11-28',
            },
            redirect: 'follow',
            signal: AbortSignal.timeout(TIMEOUT_MS),
          }),
        readRateRefusal,
      );
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(BotErrors.SKILL_SOURCE_UNAVAILABLE, {
        detail:
          error instanceof Error ? `GitHub unreachable: ${error.message}` : 'GitHub unreachable',
      });
    }
    const { response, errorBody } = exchanged;
    if (errorBody !== null) {
      if (response.status === 404 || response.status === 422 || response.status === 409) {
        throw new AppError(BotErrors.SKILL_SOURCE_NOT_FOUND, {
          detail: 'GitHub has no such public repository, ref or folder',
        });
      }
      throw new AppError(BotErrors.SKILL_SOURCE_UNAVAILABLE, {
        detail: `GitHub answered ${response.status}`,
      });
    }
    return new Uint8Array(await response.arrayBuffer());
  }
}

const readRateRefusal: RefusalReader = (errorBody) => ({
  limited: /rate limit/i.test(errorBody),
});

interface TreeItem {
  path: string;
  mode: string;
  type: string;
  size: number;
}

function treeItemOf(value: unknown): TreeItem | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (typeof row.path !== 'string' || typeof row.type !== 'string') return null;
  return {
    path: row.path,
    mode: typeof row.mode === 'string' ? row.mode : '',
    type: row.type,
    size: typeof row.size === 'number' ? row.size : 0,
  };
}

function isPresent<T>(value: T | null): value is T {
  return value !== null;
}

/** The package limits, held on the listing so nothing over them is downloaded. */
function listingRefusal(files: readonly TreeItem[]) {
  if (files.length > BOT_SKILL_PACKAGE_FILES_MAX) {
    return {
      reason: 'too-many-files' as const,
      count: files.length,
      max: BOT_SKILL_PACKAGE_FILES_MAX,
    };
  }
  let total = 0;
  for (const file of files) {
    if (file.size > BOT_SKILL_PACKAGE_FILE_BYTES_MAX) {
      return {
        reason: 'file-too-large' as const,
        path: file.path,
        size: file.size,
        max: BOT_SKILL_PACKAGE_FILE_BYTES_MAX,
      };
    }
    total += file.size;
  }
  if (total > BOT_SKILL_PACKAGE_BYTES_MAX) {
    return { reason: 'too-large' as const, size: total, max: BOT_SKILL_PACKAGE_BYTES_MAX };
  }
  return null;
}
