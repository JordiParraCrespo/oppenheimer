# @oppenheimer/backend-storage

Pluggable file storage for the API — a local filesystem driver for development
and an S3-compatible driver for production (`@aws-sdk/client-s3`, with presigned
URLs via `@aws-sdk/s3-request-presigner`).

## What's inside

- `StorageService` — abstract contract (the DI token consumers depend on).
- The drivers, built by the module and not exported: `LocalStorageService`
  (the local filesystem) and `S3StorageService` (S3 / S3-compatible object
  storage).
- `StorageModule` — selects the driver from config and binds it to
  `StorageService`.

Follows the **pluggable service** pattern: abstract class → concrete
implementations → factory in the module.

## Usage

```ts
import { StorageModule, StorageService } from '@oppenheimer/backend-storage';

constructor(private readonly storage: StorageService) {}

// Every back-end resolves `upload` to the key: persist the key, never a URL.
const key = await this.storage.upload(file, 'avatars/u/1.png', 'image/png');
// Resolve it per response (signed and expiring on S3, public on local).
const url = await this.storage.getUrl(key);
// Deleting a key with nothing under it resolves on every back-end; other errors reject.
await this.storage.delete(key);
// Reading one rejects with `StoredFileMissingError` on every back-end.
const bytes = await this.storage.download(key);
```

## Scripts

```bash
pnpm build   # tsc -> dist
pnpm dev     # tsc --watch
```

## Consumed by

`apps/api`.
