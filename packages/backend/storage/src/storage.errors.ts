/**
 * Nothing is stored under the key: every back-end's `download` rejects with
 * this and nothing else for it, so a caller can tell a file that is gone from
 * a storage that failed without knowing which back-end answered.
 */
export class StoredFileMissingError extends Error {
  override readonly name = 'StoredFileMissingError';

  constructor(key: string, options?: ErrorOptions) {
    super(`Nothing is stored under ${key}`, options);
  }
}

/**
 * A key the back-end refuses to resolve. Keys are the API's own, never a
 * request's, so this is a fault in the caller and not an answer about input.
 */
export class InvalidStorageKeyError extends Error {
  override readonly name = 'InvalidStorageKeyError';

  constructor() {
    super('The storage key resolves outside the upload directory');
  }
}
