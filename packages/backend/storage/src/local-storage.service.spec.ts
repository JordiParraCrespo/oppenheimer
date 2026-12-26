import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LocalStorageService } from './local-storage.service';
import { InvalidStorageKeyError, StoredFileMissingError } from './storage.errors';

/**
 * The key a caller supplies reaches `resolve()` directly, so the traversal
 * guard is the only thing between an avatar upload and an arbitrary write
 * outside the upload directory. It is tested against a real temporary
 * directory rather than a mocked `fs`: the guard is about how paths actually
 * resolve, and a mock would happily agree with a wrong answer.
 */

let uploadDir: string;

function storage(publicUrl = 'https://api.example.com') {
  const config = new ConfigService({ storage: { uploadDir, publicUrl } });
  return new LocalStorageService(config);
}

beforeEach(async () => {
  uploadDir = await mkdtemp(join(tmpdir(), 'oppenheimer-storage-'));
});

afterEach(async () => {
  await rm(uploadDir, { recursive: true, force: true });
});

describe('LocalStorageService', () => {
  describe('upload', () => {
    it('writes the file and returns its key, not a URL', async () => {
      const stored = await storage().upload(
        Buffer.from('hello'),
        'avatars/user-1.png',
        'image/png',
      );

      expect(stored).toBe('avatars/user-1.png');
      await expect(readFile(join(uploadDir, 'avatars/user-1.png'), 'utf8')).resolves.toBe('hello');
    });

    it('creates intermediate directories', async () => {
      await storage().upload(Buffer.from('x'), 'a/b/c/file.txt', 'text/plain');

      await expect(readFile(join(uploadDir, 'a/b/c/file.txt'), 'utf8')).resolves.toBe('x');
    });

    it('overwrites an existing key', async () => {
      const subject = storage();
      await subject.upload(Buffer.from('first'), 'k.txt', 'text/plain');
      await subject.upload(Buffer.from('second'), 'k.txt', 'text/plain');

      await expect(readFile(join(uploadDir, 'k.txt'), 'utf8')).resolves.toBe('second');
    });
  });

  describe('the traversal guard', () => {
    it.each([
      '../escaped.txt',
      '../../etc/passwd',
      'avatars/../../escaped.txt',
      'a/b/../../../escaped.txt',
    ])('rejects the relative escape %s', async (key) => {
      await expect(storage().upload(Buffer.from('x'), key, 'text/plain')).rejects.toBeInstanceOf(
        InvalidStorageKeyError,
      );
    });

    it('rejects an absolute path', async () => {
      // `resolve(uploadDir, '/etc/passwd')` is `/etc/passwd` — the upload
      // directory is discarded entirely, which is the quietest form of this bug.
      await expect(
        storage().upload(Buffer.from('x'), `${sep}etc${sep}passwd`, 'text/plain'),
      ).rejects.toBeInstanceOf(InvalidStorageKeyError);
    });

    it('rejects a sibling directory that shares the upload directory’s prefix', async () => {
      // The guard compares against `uploadDir + sep`, not the bare string. With
      // a plain `startsWith(uploadDir)`, a key resolving to `<uploadDir>-evil/x`
      // would pass — the classic off-by-one in this check.
      const key = `..${sep}${uploadDir.split(sep).pop()}-evil${sep}x.txt`;

      await expect(storage().upload(Buffer.from('x'), key, 'text/plain')).rejects.toBeInstanceOf(
        InvalidStorageKeyError,
      );
    });

    it('allows a traversal that stays inside the directory', async () => {
      // The rule is where the path lands, not whether it contains `..`.
      await expect(storage().upload(Buffer.from('x'), 'a/../b.txt', 'text/plain')).resolves.toBe(
        'a/../b.txt',
      );
      await expect(readFile(join(uploadDir, 'b.txt'), 'utf8')).resolves.toBe('x');
    });

    it('guards delete as well as upload', async () => {
      // A delete that escapes is a remote file removal, which is worse than the
      // write it mirrors.
      await expect(storage().delete('../../escaped.txt')).rejects.toBeInstanceOf(
        InvalidStorageKeyError,
      );
    });

    it('does not guard getUrl, which only builds a string', async () => {
      // `getUrl` touches no filesystem, so there is no path to escape: the
      // static handler `main.ts` mounts under `/uploads/avatars` normalises the
      // request path itself. A guard here would only reject valid keys.
      await expect(storage().getUrl('../../secret')).resolves.toBe(
        'https://api.example.com/uploads/../../secret',
      );
    });
  });

  describe('download', () => {
    it('reads back the bytes stored under a key', async () => {
      const subject = storage();
      await subject.upload(Buffer.from([1, 2, 3]), 'bot-attachments/a/b.png', 'image/png');

      await expect(subject.download('bot-attachments/a/b.png')).resolves.toEqual(
        Buffer.from([1, 2, 3]),
      );
    });

    it('rejects a key with nothing under it as missing, as S3 does', async () => {
      await expect(storage().download('never-existed/k.txt')).rejects.toBeInstanceOf(
        StoredFileMissingError,
      );
    });

    it('does not call a failed read a missing file', async () => {
      const subject = storage();
      await subject.upload(Buffer.from('x'), 'dir/k.txt', 'text/plain');

      const failure = await subject.download('dir').catch((error: unknown) => error);

      expect(failure).toMatchObject({ code: 'EISDIR' });
    });

    it('is guarded like a write: a read that escapes is a remote file disclosure', async () => {
      await expect(storage().download('../../etc/passwd')).rejects.toBeInstanceOf(
        InvalidStorageKeyError,
      );
    });
  });

  describe('delete', () => {
    it('removes a stored file', async () => {
      const subject = storage();
      await subject.upload(Buffer.from('x'), 'k.txt', 'text/plain');

      await subject.delete('k.txt');

      await expect(readFile(join(uploadDir, 'k.txt'), 'utf8')).rejects.toThrow();
    });

    it('treats a key with nothing under it as already deleted, as S3 does', async () => {
      // A retried sweep deletes the same key twice. S3's DeleteObject succeeds
      // on an absent key, so a local delete that threw ENOENT made the same
      // retry fail in development and pass in production.
      const subject = storage();
      await subject.upload(Buffer.from('x'), 'k.txt', 'text/plain');

      await subject.delete('k.txt');
      await expect(subject.delete('k.txt')).resolves.toBeUndefined();
      await expect(subject.delete('never-existed/k.txt')).resolves.toBeUndefined();
    });

    it('still surfaces every other I/O error', async () => {
      // Only absence is success. A key that names a directory cannot be
      // unlinked (EISDIR on Linux, EPERM on macOS), and swallowing that would
      // report a file gone that is still there.
      const subject = storage();
      await subject.upload(Buffer.from('x'), 'dir/k.txt', 'text/plain');

      const failure = await subject.delete('dir').catch((error: unknown) => error);

      expect(failure).toMatchObject({ code: expect.not.stringMatching(/^ENOENT$/) });
      await expect(readFile(join(uploadDir, 'dir/k.txt'), 'utf8')).resolves.toBe('x');
    });
  });

  describe('getUrl', () => {
    it('resolves a stored key to its public URL', async () => {
      const subject = storage();
      const key = await subject.upload(Buffer.from('x'), 'avatars/user-1.png', 'image/png');

      await expect(subject.getUrl(key)).resolves.toBe(
        'https://api.example.com/uploads/avatars/user-1.png',
      );
      await expect(subject.getUrl(key, 60)).resolves.toBe(
        'https://api.example.com/uploads/avatars/user-1.png',
      );
    });

    it('trims trailing slashes off the configured base', async () => {
      // Otherwise keys join as `https://api.example.com//uploads/…`, which some
      // proxies normalise and some serve as a different path.
      await expect(storage('https://api.example.com///').getUrl('k.png')).resolves.toBe(
        'https://api.example.com/uploads/k.png',
      );
    });

    it('falls back to a root-relative URL when no base is configured', async () => {
      await expect(storage('').getUrl('k.png')).resolves.toBe('/uploads/k.png');
    });
  });
});
