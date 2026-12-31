import { createHash, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { type CacheKey, CacheService, cacheKey } from '@oppenheimer/backend-cache';
import { Duration } from '@oppenheimer/backend-core';
import type { HostId, SessionId } from '@oppenheimer/shared';
import type { SessionFileMediaType } from '@oppenheimer/shared/protocol';
import type {
  ClaimedFile,
  ParkedFile,
  ParkedFilePort,
  StagedFile,
  StagedFileOwner,
} from '../application/parked-file.port';
import type { StagedFileReaderPort } from '../application/staged-file-reader.port';

// The keys keep their first name: an entry written before a deploy is still
// found after it.
const PARKED = 'session-image';
const STAGED = 'session-image:staged';
const OWNER = 'session-image:owner';

/**
 * Two minutes for a paste: long enough for a runner on a slow link to pull the
 * file, short enough that a paste nobody collected is not kept.
 */
export const PARKED_FILE_TTL_SECONDS = 120;

/**
 * An hour for a first task's files: they must outlast a create that waits for
 * its host to reconnect, and the log names them until then.
 */
export const CLAIMED_FILE_TTL_SECONDS = Duration.hours(1).toSeconds();

/** Ten minutes: uploads happen when the task is sent, so this only outlasts a create and its retry. */
export const STAGED_FILE_TTL_SECONDS = Duration.minutes(10).toSeconds();

/**
 * How many uploads one person may have waiting. Each is up to 5 MB in the
 * Redis that also backs sign-in and rate limits, so the bound is on bytes held,
 * not on requests made: two tasks' worth of files.
 */
export const STAGED_FILES_PER_OWNER = 10;

interface Parked {
  hostId: HostId;
  sessionId: SessionId;
  mediaType: SessionFileMediaType;
  data: string;
}

interface Staged extends StagedFileOwner {
  mediaType: SessionFileMediaType;
  data: string;
}

/**
 * `ParkedFilePort` in the shared cache, where attach tickets also live, and
 * `StagedFileReaderPort` over the same staged uploads.
 */
@Injectable()
export class CacheParkedFileAdapter implements ParkedFilePort, StagedFileReaderPort {
  constructor(private readonly cache: CacheService) {}

  async park(commandId: string, file: ParkedFile): Promise<void> {
    await this.cache.set(
      parkedKey(commandId),
      {
        hostId: file.hostId,
        sessionId: file.sessionId,
        mediaType: file.mediaType,
        data: file.data.toString('base64'),
      },
      PARKED_FILE_TTL_SECONDS,
    );
  }

  async stage(file: StagedFile): Promise<string | undefined> {
    const id = contentId(file);
    const staged: Staged = {
      organizationId: file.organizationId,
      userId: file.userId,
      mediaType: file.mediaType,
      data: file.data.toString('base64'),
    };
    // Counted and written in one step, so uploads sent at once cannot pass the
    // cap together. An expired file frees its place, and the same bytes again
    // take no new one.
    const stored = await this.cache.setWithinLimit(
      {
        index: cacheKey<string[]>(OWNER, file.organizationId, file.userId),
        namespace: STAGED,
        id,
        limit: STAGED_FILES_PER_OWNER,
      },
      staged,
      STAGED_FILE_TTL_SECONDS,
    );
    return stored ? id : undefined;
  }

  async claim(
    ids: readonly string[],
    owner: StagedFileOwner,
    target: { hostId: HostId; sessionId: SessionId },
  ): Promise<ClaimedFile[] | undefined> {
    const staged = await this.read(ids, owner);
    if (!staged) return undefined;
    return Promise.all(
      staged.map(async (file) => {
        // A fresh id per claim: the same screenshot in two sessions is two
        // pulls by two hosts, never one record they race for.
        const imageId = randomUUID();
        await this.cache.set(
          parkedKey(imageId),
          { ...target, mediaType: file.mediaType, data: file.data },
          CLAIMED_FILE_TTL_SECONDS,
        );
        return { imageId, mediaType: file.mediaType };
      }),
    );
  }

  async readStaged(
    ids: readonly string[],
    owner: StagedFileOwner,
  ): Promise<StagedFile[] | undefined> {
    const staged = await this.read(ids, owner);
    return staged?.map((file) => ({ ...file, data: Buffer.from(file.data, 'base64') }));
  }

  async collect(imageId: string, hostId: HostId): Promise<ParkedFile | undefined> {
    const key = parkedKey(imageId);
    const peeked = await this.cache.get(key);
    if (!peeked || peeked.hostId !== hostId) return undefined;
    // Taken in one command, so two pulls of one id cannot both succeed.
    const stored = await this.cache.take(key);
    if (!stored) return undefined;
    return {
      hostId: stored.hostId,
      sessionId: stored.sessionId,
      mediaType: stored.mediaType,
      data: Buffer.from(stored.data, 'base64'),
    };
  }

  /** Each id's staged file when every one is waiting for `owner`, in order. */
  private async read(
    ids: readonly string[],
    owner: StagedFileOwner,
  ): Promise<Staged[] | undefined> {
    if (ids.length === 0) return [];
    const found = await this.cache.mget(ids.map((id) => cacheKey<Staged>(STAGED, id)));
    const mine = (file: Staged | undefined): file is Staged =>
      file?.organizationId === owner.organizationId && file?.userId === owner.userId;
    return found.every(mine) ? found : undefined;
  }
}

function parkedKey(id: string): CacheKey<Parked> {
  return cacheKey(PARKED, id);
}

/**
 * The id an upload is named by: its owner and its bytes, shaped as a UUID. The
 * same file uploaded again by the same person is the same id, which is what
 * lets a create be retried with the body it was first sent with.
 */
function contentId(file: StagedFile): string {
  const hex = createHash('sha256')
    // The type too: the same text staged as notes.md and as data.json is two
    // uploads, each keeping the type its response named.
    .update(`${file.organizationId}:${file.userId}:${file.mediaType}:`)
    .update(file.data)
    .digest('hex');
  // Version 8 ("custom") and the RFC 4122 variant, so it parses as a UUID.
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `8${hex.slice(13, 16)}`,
    ((Number.parseInt(hex[16] ?? '0', 16) & 0x3) | 0x8).toString(16) + hex.slice(17, 20),
    hex.slice(20, 32),
  ].join('-');
}
