import { randomUUID } from 'node:crypto';
import type { KeysetCursor, KeysetPage } from '@oppenheimer/backend-ddd';
import { queueFake } from '../../../__tests__/store-fakes.spec-support';
import { configDefaults, configStub } from '../../../config/__tests__/config-stub';
import { botAttachmentRepositoryFake } from '../../__tests__/bot-chat-ports.spec-support';
import type { BotAttachmentRepositoryPort } from '../../database/bot-attachment.repository.port';
import {
  BOT_ATTACHMENT_UNSENT_TTL_MS,
  BotAttachmentEntity,
} from '../../domain/messages/bot-attachment.entity';
import type { BotAttachmentFilesPort } from '../bot-attachment-files.port';
import { BotAttachmentRetentionProcessor } from '../bot-attachment-retention.processor';

/**
 * The daily sweep of chat images no message carries: a day old at least, the
 * file deleted before the row, and a row whose file could not be deleted kept
 * for the next night, so no file is ever left without a row to find it by. A
 * file storage keeps refusing never stops the sweep from reaching the rows
 * after it, and never makes it read the same rows twice in a night.
 */
const { retention } = configDefaults();
const DAY_MS = 24 * 60 * 60 * 1000;

function image(createdAt = new Date(Date.now() - 2 * DAY_MS)) {
  const uploaded = BotAttachmentEntity.upload(
    {
      organizationId: randomUUID(),
      botId: randomUUID(),
      uploadedByUserId: randomUUID(),
      mimeType: 'image/png',
      sizeBytes: 10,
      name: 'shot.png',
    },
    'png',
  );
  return BotAttachmentEntity.create({ id: uploaded.id, createdAt, props: uploaded.getProps() });
}

/** `count` images uploaded a millisecond apart, oldest first, all past the cutoff. */
function images(count: number): BotAttachmentEntity[] {
  const start = Date.now() - 3 * DAY_MS;
  return Array.from({ length: count }, (_, i) => image(new Date(start + i)));
}

function order(a: BotAttachmentEntity, b: BotAttachmentEntity): number {
  return a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id);
}

/** The table as the repository reads it: oldest first, resuming after a cursor. */
function setup(rows: BotAttachmentEntity[], batchSize = retention.batchSize, maxBatches = 200) {
  const table = new Map(rows.map((row) => [row.id, row]));
  const attachments = {
    findUnclaimedBefore: vi.fn(
      async (
        cutoff: Date,
        limit: number,
        after?: KeysetCursor,
      ): Promise<KeysetPage<BotAttachmentEntity>> => {
        const sorted = [...table.values()]
          .filter((row) => row.createdAt < cutoff)
          .sort(order)
          .filter(
            (row) =>
              !after ||
              row.createdAt.getTime() > Date.parse(after.key) ||
              (row.createdAt.getTime() === Date.parse(after.key) && row.id > after.id),
          );
        const items = sorted.slice(0, limit);
        const last = items[items.length - 1];
        const next =
          sorted.length > limit && last ? { key: last.createdAt.toISOString(), id: last.id } : null;
        return { items, next };
      },
    ),
    deleteUnclaimed: vi.fn(async (ids: readonly string[]) => {
      for (const id of ids) table.delete(id);
      return ids.length;
    }),
  } satisfies Partial<BotAttachmentRepositoryPort>;
  const files = {
    store: vi.fn(),
    read: vi.fn(),
    remove: vi.fn(async (_key: string) => undefined),
  } satisfies BotAttachmentFilesPort;
  const queue = queueFake({ upsertJobScheduler: vi.fn(async () => undefined) });
  const subject = new BotAttachmentRetentionProcessor(
    botAttachmentRepositoryFake(attachments),
    files,
    queue,
    configStub({ retention: { batchSize, maxBatches } }),
  );
  /** Storage refuses these keys every time it is asked. */
  function refuse(...stuck: BotAttachmentEntity[]) {
    const keys = new Set(stuck.map((row) => row.storageKey));
    files.remove.mockImplementation(async (key: string) => {
      if (keys.has(key)) throw new Error('AccessDenied');
    });
  }
  return { subject, attachments, files, queue, table, refuse };
}

describe('BotAttachmentRetentionProcessor', () => {
  it('deletes each unsent image’s file, then its row, a day after upload', async () => {
    const [first, second] = images(2);
    const fresh = image(new Date());
    const { subject, attachments, files, table } = setup([first, second, fresh]);
    const before = Date.now();

    await expect(subject.process()).resolves.toEqual({ attachments: 2 });
    const after = Date.now();

    const [cutoff, limit, cursor] = attachments.findUnclaimedBefore.mock.calls[0];
    expect(cutoff.getTime()).toBeGreaterThanOrEqual(before - BOT_ATTACHMENT_UNSENT_TTL_MS);
    expect(cutoff.getTime()).toBeLessThanOrEqual(after - BOT_ATTACHMENT_UNSENT_TTL_MS);
    expect(limit).toBe(retention.batchSize);
    expect(cursor).toBeUndefined();
    expect(files.remove.mock.calls.map(([key]) => key)).toEqual([
      first.storageKey,
      second.storageKey,
    ]);
    expect(attachments.deleteUnclaimed).toHaveBeenCalledWith([first.id, second.id]);
    expect([...table.keys()]).toEqual([fresh.id]);
  });

  it('keeps the row of a file storage would not delete, for the next night', async () => {
    const [kept, gone] = images(2);
    const { subject, attachments, table, refuse } = setup([kept, gone]);
    refuse(kept);

    await expect(subject.process()).resolves.toEqual({ attachments: 1 });
    expect(attachments.deleteUnclaimed).toHaveBeenCalledWith([gone.id]);
    expect([...table.keys()]).toEqual([kept.id]);
  });

  // Regression: a refused file at the front of a full batch made the batch
  // short, which ended the night, so the rows behind it waited for nights to
  // come, and never came once a batch's worth of files kept failing.
  it('reaches the rows behind a full batch whose first file storage keeps refusing', async () => {
    const rows = images(7);
    const [stuck] = rows;
    const { subject, attachments, files, table, refuse } = setup(rows, 3);
    refuse(stuck);

    await expect(subject.process()).resolves.toEqual({ attachments: 6 });

    expect([...table.keys()]).toEqual([stuck.id]);
    // Each file tried once: the sweep resumes after the last row it read, not from the front.
    expect(files.remove.mock.calls.map(([key]) => key)).toEqual(rows.map((row) => row.storageKey));
    expect(attachments.findUnclaimedBefore).toHaveBeenCalledTimes(3);
    expect(attachments.findUnclaimedBefore.mock.calls[1][2]).toEqual({
      key: rows[2].createdAt.toISOString(),
      id: rows[2].id,
    });
  });

  it('keeps the night’s work bounded when every file is refused, and keeps every row', async () => {
    const rows = images(10);
    const { subject, attachments, files, table, refuse } = setup(rows, 3, 2);
    refuse(...rows);
    const untouched = rows.map((row) => ({ ...row.getProps(), createdAt: row.createdAt }));

    await expect(subject.process()).resolves.toEqual({ attachments: 0 });

    // Two statements of three: the rest is the next night's, from the front again.
    expect(attachments.findUnclaimedBefore).toHaveBeenCalledTimes(2);
    expect(files.remove).toHaveBeenCalledTimes(6);
    expect(new Set(files.remove.mock.calls.map(([key]) => key)).size).toBe(6);
    expect(table.size).toBe(10);
    // Ownership and age untouched: a refused row is retried as it was, not re-dated.
    expect(rows.map((row) => ({ ...row.getProps(), createdAt: row.createdAt }))).toEqual(untouched);

    files.remove.mockClear();
    attachments.findUnclaimedBefore.mockClear();
    await subject.process();
    expect(attachments.findUnclaimedBefore.mock.calls[0][2]).toBeUndefined();
    expect(files.remove.mock.calls[0][0]).toBe(rows[0].storageKey);
  });

  it('ends on the final partial batch without another read', async () => {
    const rows = images(5);
    const { subject, attachments, table } = setup(rows, 3);

    await expect(subject.process()).resolves.toEqual({ attachments: 5 });
    expect(attachments.findUnclaimedBefore).toHaveBeenCalledTimes(2);
    expect(attachments.deleteUnclaimed.mock.calls.map(([ids]) => ids)).toEqual([
      rows.slice(0, 3).map((row) => row.id),
      rows.slice(3).map((row) => row.id),
    ]);
    expect(table.size).toBe(0);
  });

  it('reads nothing more on an empty table', async () => {
    const { subject, attachments } = setup([]);
    await expect(subject.process()).resolves.toEqual({ attachments: 0 });
    expect(attachments.findUnclaimedBefore).toHaveBeenCalledTimes(1);
  });

  it('schedules itself once, by id, so every replica upserts the same entry', async () => {
    const { subject, queue } = setup([]);
    await subject.onApplicationBootstrap();
    expect(queue.upsertJobScheduler).toHaveBeenCalledWith(
      'bot-attachment-retention-daily',
      { pattern: '29 5 * * *', tz: 'UTC' },
      { name: 'purge' },
    );
  });
});
