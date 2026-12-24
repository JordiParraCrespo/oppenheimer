/**
 * Where uploaded files live. The contract is the same whichever back-end the
 * module selected: a file is stored under a **key**, the key is what callers
 * persist, and a URL is derived from it at read time with `getUrl` (a private
 * bucket's URL is signed and expires, so a URL is never worth storing).
 */
export abstract class StorageService {
  /** Store `file` under `key`, overwriting what was there; resolves to the key. */
  abstract upload(file: Buffer, key: string, mimeType: string): Promise<string>;
  /**
   * Remove what is stored under `key`. A key with nothing under it is already
   * deleted and resolves, on every back-end (S3's DeleteObject does the same),
   * so a retried delete is safe; any other failure rejects.
   */
  abstract delete(key: string): Promise<void>;
  /**
   * The bytes stored under `key`, for a caller that serves or forwards a private
   * file itself. A key with nothing under it rejects with `StoredFileMissingError`
   * on every back-end; any other failure rejects as itself.
   */
  abstract download(key: string): Promise<Buffer>;
  /**
   * A URL a browser can load `key` from. S3 signs it for `expiresIn` seconds
   * (default 3600); the local back-end serves a stable public URL and ignores it.
   */
  abstract getUrl(key: string, expiresIn?: number): Promise<string>;
}
