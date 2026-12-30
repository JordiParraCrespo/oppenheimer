import { describe, expect, it, vi } from 'vitest';
import {
  botAttachmentFilesFake,
  botAttachmentRepositoryFake,
} from '../../__tests__/bot-chat-ports.spec-support';
import { BotAttachmentStoreResolver } from '../messages/bot-attachment-store.resolver';

const image = {
  organizationId: '11111111-1111-4111-8111-111111111111',
  botId: '22222222-2222-4222-8222-222222222222',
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
  const store = new BotAttachmentStoreResolver(
    botAttachmentRepositoryFake(attachments),
    botAttachmentFilesFake(files),
  );
  return { store, files, done };
}

describe('BotAttachmentStoreResolver', () => {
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

  it('answers with the refusal also when the bytes cannot be taken back', async () => {
    const refused = new Error('the row was refused');
    const { store, files } = setup(() => Promise.reject(refused));
    files.remove.mockRejectedValue(new Error('the storage is away'));
    await expect(store.store(image)).rejects.toBe(refused);
  });
});
