import { Injectable } from '@nestjs/common';
import { StorageService } from '@oppenheimer/backend-storage';
import type { BotHomeBundlesPort } from './bot-home-bundles.port';

const BUNDLE_MEDIA_TYPE = 'application/octet-stream';

@Injectable()
export class StorageBotHomeBundlesAdapter implements BotHomeBundlesPort {
  constructor(private readonly storage: StorageService) {}

  async keep(botId: string, bundle: Buffer): Promise<void> {
    await this.storage.upload(bundle, keyOf(botId), BUNDLE_MEDIA_TYPE);
  }

  async find(botId: string): Promise<Buffer | undefined> {
    try {
      return await this.storage.download(keyOf(botId));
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

function isMissing(error: unknown): boolean {
  const { code, name, $metadata } = error as {
    code?: string;
    name?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return code === 'ENOENT' || name === 'NoSuchKey' || $metadata?.httpStatusCode === 404;
}
