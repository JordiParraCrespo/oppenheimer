import { Injectable } from '@nestjs/common';
import type { OrganizationId } from '@oppenheimer/shared';
import type { MailWatchState, PendingDelivery, TrackedItem } from '../domain/mail-track.types';
import type { TrackedItemRecord } from './mail-watch-state.orm-entity';

function itemOf(input: unknown): TrackedItem | null {
  if (typeof input !== 'object' || input === null) return null;
  const { key, state, messageId, at } = input as Record<string, unknown>;
  if (typeof key !== 'string' || typeof state !== 'string' || typeof messageId !== 'string') {
    return null;
  }
  const date = typeof at === 'string' ? new Date(at) : null;
  return date && !Number.isNaN(date.getTime()) ? { key, state, messageId, at: date } : null;
}

function pendingOf(input: unknown): PendingDelivery | null {
  if (typeof input !== 'object' || input === null) return null;
  const { deliveryId, payload } = input as Record<string, unknown>;
  if (typeof deliveryId !== 'string' || typeof payload !== 'object' || payload === null) {
    return null;
  }
  return { deliveryId, payload: payload as Record<string, unknown> };
}

/** A tracked watch's ledger, row to state and back; an item the row holds malformed is dropped. */
@Injectable()
export class MailWatchStateMapper {
  toDomain(record: {
    triggerId: string;
    organizationId: OrganizationId;
    historyId: string | null;
    items: unknown;
    pending: unknown;
    version: number;
  }): MailWatchState {
    return {
      triggerId: record.triggerId,
      organizationId: record.organizationId,
      historyId: record.historyId,
      items: Array.isArray(record.items) ? record.items.flatMap((item) => itemOf(item) ?? []) : [],
      pending: pendingOf(record.pending),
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
