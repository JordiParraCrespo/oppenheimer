import { Injectable } from '@nestjs/common';
import type { TrackedItemRecord } from './database/mail-watch-state.orm-entity';
import type { MailWatchState, TrackedItem } from './domain/mail-track.types';

/** A tracked watch's ledger, row to state and back; an item the row holds malformed is dropped. */
@Injectable()
export class MailWatchStateMapper {
  toDomain(record: {
    triggerId: string;
    organizationId: string;
    historyId: string | null;
    items: unknown;
    version: number;
  }): MailWatchState {
    return {
      triggerId: record.triggerId,
      organizationId: record.organizationId,
      historyId: record.historyId,
      items: Array.isArray(record.items) ? record.items.flatMap((item) => itemOf(item) ?? []) : [],
      version: record.version,
    };
  }

  toItemRecords(items: readonly TrackedItem[]): TrackedItemRecord[] {
    return items.map((item) => ({
      key: item.key,
      state: item.state,
      messageId: item.messageId,
      at: item.at.toISOString(),
    }));
  }
}

function itemOf(input: unknown): TrackedItem | null {
  if (typeof input !== 'object' || input === null) return null;
  const { key, state, messageId, at } = input as Record<string, unknown>;
  if (typeof key !== 'string' || typeof state !== 'string' || typeof messageId !== 'string') {
    return null;
  }
  const date = typeof at === 'string' ? new Date(at) : null;
  return date && !Number.isNaN(date.getTime()) ? { key, state, messageId, at: date } : null;
}
