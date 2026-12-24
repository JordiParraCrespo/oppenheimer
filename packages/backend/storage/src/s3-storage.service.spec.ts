import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { S3StorageService } from './s3-storage.service';
import { StoredFileMissingError } from './storage.errors';

function storage(s3Endpoint = 'https://s3.example.com') {
  const config = new ConfigService({
    storage: {
      s3Bucket: 'bucket',
      s3Region: 'auto',
      s3Endpoint,
      s3AccessKeyId: 'id',
      s3SecretAccessKey: 'secret',
    },
  });
  return new S3StorageService(config);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('S3StorageService', () => {
  it('puts the object and resolves to its key, as the local back-end does', async () => {
    const send = vi
      .spyOn(S3Client.prototype, 'send')
      .mockImplementation(async () => ({ $metadata: {} }));

    await expect(storage().upload(Buffer.from('x'), 'avatars/u/1.png', 'image/png')).resolves.toBe(
      'avatars/u/1.png',
    );

    const [command] = send.mock.calls[0] as [PutObjectCommand];
    expect(command).toBeInstanceOf(PutObjectCommand);
    expect(command.input).toMatchObject({
      Bucket: 'bucket',
      Key: 'avatars/u/1.png',
      ContentType: 'image/png',
    });
  });

  it('reads an object back as its bytes', async () => {
    const send = vi.spyOn(S3Client.prototype, 'send').mockImplementation(async () => ({
      $metadata: {},
      Body: { transformToByteArray: async () => new Uint8Array([7, 8]) },
    }));

    await expect(storage().download('bot-attachments/a/b.png')).resolves.toEqual(
      Buffer.from([7, 8]),
    );
    const [command] = send.mock.calls[0] as [GetObjectCommand];
    expect(command).toBeInstanceOf(GetObjectCommand);
    expect(command.input).toMatchObject({ Bucket: 'bucket', Key: 'bot-attachments/a/b.png' });
  });

  // Answered over the wire, so the names are the ones the SDK reads off S3's XML.
  it.each([
    ['a key with nothing under it is a missing file', 'NoSuchKey', true],
    ['a bucket that does not exist is not', 'NoSuchBucket', false],
  ])('%s', async (_label, code, missing) => {
    const server = createServer((_request, response) => {
      response.writeHead(404, { 'content-type': 'application/xml' });
      response.end(`<?xml version="1.0"?><Error><Code>${code}</Code><Message>no</Message></Error>`);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const { port } = server.address() as AddressInfo;
      const failure = await storage(`http://127.0.0.1:${port}`)
        .download('bot-homes/a.bundle')
        .catch((error: unknown) => error);

      expect(failure).toMatchObject(
        missing ? { name: 'StoredFileMissingError', cause: { name: code } } : { name: code },
      );
      expect(failure instanceof StoredFileMissingError).toBe(missing);
    } finally {
      server.close();
    }
  });

  it('deletes the object and lets a failure through', async () => {
    // An absent key is S3's own success; only that is a no-op. A denied or
    // failed request must reject, so the parity with the local back-end is
    // not bought by a catch-all here.
    const send = vi
      .spyOn(S3Client.prototype, 'send')
      .mockImplementationOnce(async () => ({ $metadata: {} }));
    await expect(storage().delete('avatars/u/1.png')).resolves.toBeUndefined();
    const [command] = send.mock.calls[0] as [DeleteObjectCommand];
    expect(command).toBeInstanceOf(DeleteObjectCommand);
    expect(command.input).toMatchObject({ Bucket: 'bucket', Key: 'avatars/u/1.png' });

    send.mockRejectedValueOnce(Object.assign(new Error('Access Denied'), { name: 'AccessDenied' }));
    await expect(storage().delete('avatars/u/1.png')).rejects.toThrow('Access Denied');
  });

  it('signs a URL for the key with getUrl', async () => {
    const url = await storage().getUrl('avatars/u/1.png', 60);

    expect(url).toContain('avatars/u/1.png');
    expect(url).toContain('X-Amz-Expires=60');
  });
});
