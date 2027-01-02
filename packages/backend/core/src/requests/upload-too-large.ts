import { PayloadTooLargeException } from '@nestjs/common';

/**
 * Multer's own error, and the `PayloadTooLargeException` Nest converts it to,
 * are both accepted: `@nestjs/platform-express` maps `LIMIT_FILE_SIZE` before
 * rejecting, but the raw error surfaces when multer is invoked directly.
 */
export function isUploadTooLarge(error: unknown): boolean {
  if (error instanceof PayloadTooLargeException) return true;
  return (error as { code?: unknown } | null)?.code === 'LIMIT_FILE_SIZE';
}
