# @oppenheimer/backend-storage — Agent Instructions

Pluggable file storage (local filesystem or S3) for the NestJS API.

> Read the root [`CLAUDE.md`](../../../CLAUDE.md) and
> [`.agents/rules/backend-packages.md`](../../../.agents/rules/backend-packages.md).

## Layout

```
src/
├── storage.module.ts        # NestJS module + factory
├── storage.service.ts       # abstract StorageService (the port)
├── storage.errors.ts        # what a back-end rejects with, whichever it is
├── local-storage.service.ts # local filesystem implementation
├── s3-storage.service.ts    # S3-compatible implementation
└── index.ts
```

## Conventions

- **Pluggable service pattern**: abstract `StorageService` → concrete
  implementations (local / S3) → chosen by the factory in `StorageModule`.
  Add a backend as another concrete class; keep the abstract contract stable.
- **`upload` resolves to the key on every back-end**, and `getUrl` is the only
  way to a URL. Callers persist keys; a URL (signed and expiring on S3) is
  derived at read time.
- **`delete` of an absent key resolves on every back-end.** S3's DeleteObject
  already does; the local driver treats `ENOENT` the same and rethrows every
  other error. A new back-end keeps that parity and has a test for it.
- **`download` of an absent key rejects with `StoredFileMissingError` on every
  back-end**, and any other failure rejects as itself. A driver throws no Nest
  HTTP exception: what a failure means to a request is the caller's.
- Ships **CommonJS**.

## Commands

```bash
pnpm --filter @oppenheimer/backend-storage build
pnpm --filter @oppenheimer/backend-storage dev
```
