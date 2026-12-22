import { mkdir, mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { StorageService } from '@oppenheimer/backend-storage';
import { storageServiceFake } from '../../../__tests__/platform-fakes.spec-support';
import { StorageBotAttachmentFilesAdapter } from '../storage-bot-attachment-files.adapter';

/**
 * Deleting a chat image's file for the retention sweep, over a disk the way
 * the local storage driver writes it (`unlink`, whose missing file is
 * `ENOENT`): a file a sweep already deleted (it died before the row went) is
 * deleted, so its row goes too; any other refusal stays one, so the row is
 * kept for the next night.
 */
describe('StorageBotAttachmentFilesAdapter.remove', () => {
  let dir: string;
  let storage: StorageService;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'bot-attachments-'));
    storage = storageServiceFake({
      upload: async (file: Buffer, key: string) => {
        await mkdir(dirname(join(dir, key)), { recursive: true });
        await writeFile(join(dir, key), file);
        return key;
      },
      download: (key: string) => readFile(join(dir, key)),
      delete: (key: string) => unlink(join(dir, key)),
    });
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('deletes a stored file', async () => {
    const files = new StorageBotAttachmentFilesAdapter(storage);
    await files.store('bot-attachments/o/b/a.png', Buffer.from('png'), 'image/png');

    await files.remove('bot-attachments/o/b/a.png');
    await expect(files.read('bot-attachments/o/b/a.png')).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('answers a file already gone as deleted', async () => {
    const files = new StorageBotAttachmentFilesAdapter(storage);
    await expect(files.remove('bot-attachments/o/b/gone.png')).resolves.toBeUndefined();
  });

  it('passes on any other refusal, so the sweep keeps the row', async () => {
    const refusing = storageServiceFake({
      delete: vi.fn(async () => {
        throw Object.assign(new Error('AccessDenied'), { code: 'EACCES' });
      }),
    });
    const files = new StorageBotAttachmentFilesAdapter(refusing);
    await expect(files.remove('bot-attachments/o/b/a.png')).rejects.toThrow('AccessDenied');
  });
});
