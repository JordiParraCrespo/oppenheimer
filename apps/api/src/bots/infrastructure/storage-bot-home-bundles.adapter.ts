import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { StorageService } from '@oppenheimer/backend-storage';
import type { BotHomeBundlesPort } from './bot-home-bundles.port';

const BUNDLE_MEDIA_TYPE = 'application/octet-stream';

@Injectable()
export class StorageBotHomeBundlesAdapter implements BotHomeBundlesPort {
  constructor(private readonly storage: StorageService) {}

  /**
   * The bundle, then its digest: a reader between the two sees the new
   * bundle under the old digest, which only costs a host one fetch.
   */
  async keep(botId: string, bundle: Buffer): Promise<void> {
    await this.storage.upload(bundle, keyOf(botId), BUNDLE_MEDIA_TYPE);
    const digest = createHash('sha256').update(bundle).digest('hex');
    await this.storage.upload(Buffer.from(digest), digestKeyOf(botId), 'text/plain');
  }

  async digest(botId: string): Promise<string | undefined> {
    return (await this.read(digestKeyOf(botId)))?.toString('utf8').trim();
  }

  find(botId: string): Promise<Buffer | undefined> {
    return this.read(keyOf(botId));
  }

  private async read(key: string): Promise<Buffer | undefined> {
    try {
      return await this.storage.download(key);
    } catch (error) {
      if (isMissing(error)) return undefined;
      throw error;
    }
  }
}

/** One key per bot: a newer bundle replaces the one before it. */
function keyOf(botId: string): string {
  return `bot-homes/${botId.toLowerCase()}.bundle`;
}

function digestKeyOf(botId: string): string {
  return `${keyOf(botId)}.sha256`;
}

function isMissing(error: unknown): boolean {
  const { code, name, $metadata } = error as {
    code?: string;
    name?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return code === 'ENOENT' || name === 'NoSuchKey' || $metadata?.httpStatusCode === 404;
}
