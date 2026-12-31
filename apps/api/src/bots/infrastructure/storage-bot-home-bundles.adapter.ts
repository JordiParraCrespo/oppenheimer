import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { StorageService, StoredFileMissingError } from '@oppenheimer/backend-storage';
import type { BotId } from '@oppenheimer/shared';
import type { BotHomeBundlesPort } from './bot-home-bundles.port';

const BUNDLE_MEDIA_TYPE = 'application/octet-stream';

@Injectable()
export class StorageBotHomeBundlesAdapter implements BotHomeBundlesPort {
  constructor(private readonly storage: StorageService) {}

  /**
   * The bundle, then its digest: a reader between the two sees the new
   * bundle under the old digest, which only costs a host one fetch.
   */
  async keep(botId: BotId, bundle: Buffer): Promise<void> {
    await this.storage.upload(bundle, keyOf(botId), BUNDLE_MEDIA_TYPE);
    const digest = createHash('sha256').update(bundle).digest('hex');
    await this.storage.upload(Buffer.from(digest), digestKeyOf(botId), 'text/plain');
  }

  async digest(botId: BotId): Promise<string | undefined> {
    return (await this.read(digestKeyOf(botId)))?.toString('utf8').trim();
  }

  find(botId: BotId): Promise<Buffer | undefined> {
    return this.read(keyOf(botId));
  }

  private async read(key: string): Promise<Buffer | undefined> {
    try {
      return await this.storage.download(key);
    } catch (error) {
      if (error instanceof StoredFileMissingError) return undefined;
      throw error;
    }
  }
}

/** One key per bot: a newer bundle replaces the one before it. */
function keyOf(botId: BotId): string {
  return `bot-homes/${botId.toLowerCase()}.bundle`;
}

function digestKeyOf(botId: BotId): string {
  return `${keyOf(botId)}.sha256`;
}
