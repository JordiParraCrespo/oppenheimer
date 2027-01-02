import { Logger } from '@nestjs/common';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import {
  botAttachmentFilesFake,
  botAttachmentRepositoryFake,
} from '../../__tests__/bot-chat-ports.spec-support';
import { BotAttachmentStorePolicy } from '../messages/bot-attachment-store.policy';

const image = {
  organizationId: testId<OrganizationId>('11111111-1111-4111-8111-111111111111'),
  botId: testId<BotId>('22222222-2222-4222-8222-222222222222'),
  uploadedByUserId: null,
  mimeType: 'image/png',
  name: 'shot.png',
  bytes: Buffer.from('some bytes'),
  extension: 'png',
} as const;

function setup(insert: () => Promise<void>) {
  const done: string[] = [];
  const files = {
    store: vi.fn(async () => void done.push('file')),
    remove: vi.fn(async () => void done.push('file taken back')),
  };
  const attachments = {
    insert: vi.fn(async () => {
      done.push('row');
      await insert();
    }),
  };
  const store = new BotAttachmentStorePolicy(
    botAttachmentRepositoryFake(attachments),
    botAttachmentFilesFake(files),
  );
  return { store, files, done };
}

describe('BotAttachmentStorePolicy', () => {
  // What breaks this: a row that names a file which is not there yet, so the chat draws a broken image.
  it('stores the bytes before the row, and sizes the attachment by them', async () => {
    const { store, files, done } = setup(async () => {});
    const attachment = await store.store(image);
    expect(done).toEqual(['file', 'row']);
    expect(attachment.toMessageAttachment()).toMatchObject({
      mimeType: 'image/png',
      name: 'shot.png',
      sizeBytes: image.bytes.length,
    });
    expect(attachment.storageKey).toMatch(/\.png$/);
    expect(files.store).toHaveBeenCalledWith(attachment.storageKey, image.bytes, 'image/png');
  });

  // What breaks this: a file nobody can find or delete, since no row names it.
  it('takes the bytes back when the row is refused, and answers with the refusal', async () => {
    const refused = new Error('the row was refused');
    const { store, files, done } = setup(() => Promise.reject(refused));
    await expect(store.store(image)).rejects.toBe(refused);
    expect(done).toEqual(['file', 'row', 'file taken back']);
    expect(files.remove).toHaveBeenCalledTimes(1);
  });

  it('answers with the refusal also when the bytes cannot be taken back, and logs the file’s key', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const refused = new Error('the row was refused');
    const { store, files } = setup(() => Promise.reject(refused));
    files.remove.mockRejectedValue(new Error('the storage is away'));
    await expect(store.store(image)).rejects.toBe(refused);
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ storageKey: files.remove.mock.calls[0]?.at(0) }),
    );
    warn.mockRestore();
  });
});
