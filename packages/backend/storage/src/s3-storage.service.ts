import {
  DeleteObjectCommand,
  GetObjectCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { StoredFileMissingError } from './storage.errors';
import { StorageService } from './storage.service';

@Injectable()
export class S3StorageService extends StorageService {
  private s3: S3Client;
  private bucket: string;

  constructor(private readonly configService: ConfigService) {
    super();
    this.bucket = this.configService.get('storage.s3Bucket') || 'oppenheimer';
    this.s3 = new S3Client({
      region: this.configService.get('storage.s3Region') || 'auto',
      endpoint: this.configService.get('storage.s3Endpoint'),
      credentials: {
        accessKeyId: this.configService.get('storage.s3AccessKeyId') || '',
        secretAccessKey: this.configService.get('storage.s3SecretAccessKey') || '',
      },
      forcePathStyle: true,
    });
  }

  async upload(file: Buffer, key: string, mimeType: string): Promise<string> {
    await this.s3.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: file,
        ContentType: mimeType,
      }),
    );
    return key;
  }

  async delete(key: string): Promise<void> {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  async download(key: string): Promise<Buffer> {
    const object = await this.s3
      .send(new GetObjectCommand({ Bucket: this.bucket, Key: key }))
      .catch((error: unknown) => {
        // By name, not by a 404: a bucket that does not exist is a 404 too, and
        // that is a deployment to fix, not a file that is gone.
        if (error instanceof NoSuchKey) throw new StoredFileMissingError(key, { cause: error });
        throw error;
      });
    if (!object.Body) throw new StoredFileMissingError(key);
    return Buffer.from(await object.Body.transformToByteArray());
  }

  async getUrl(key: string, expiresIn = 3600): Promise<string> {
    const command = new GetObjectCommand({ Bucket: this.bucket, Key: key });
    return getSignedUrl(this.s3, command, { expiresIn });
  }
}
