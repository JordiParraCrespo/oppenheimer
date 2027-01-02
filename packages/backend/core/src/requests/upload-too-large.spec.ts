import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { isUploadTooLarge } from './upload-too-large';

describe('isUploadTooLarge', () => {
  // What breaks this: a file over the limit answered with a plain 400 or a 500, which never says the limit.
  it('knows multer’s own refusal and the one Nest turns it into, and nothing else', () => {
    expect(isUploadTooLarge(new PayloadTooLargeException())).toBe(true);
    expect(isUploadTooLarge(Object.assign(new Error('x'), { code: 'LIMIT_FILE_SIZE' }))).toBe(true);
    expect(isUploadTooLarge(Object.assign(new Error('x'), { code: 'LIMIT_FILE_COUNT' }))).toBe(
      false,
    );
    expect(isUploadTooLarge(new BadRequestException())).toBe(false);
    expect(isUploadTooLarge(null)).toBe(false);
  });
});
