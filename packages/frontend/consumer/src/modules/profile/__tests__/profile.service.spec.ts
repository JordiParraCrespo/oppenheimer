import { AppError } from '@oppenheimer/frontend-core/kernel';
import { AVATAR_MAX_BYTES } from '@oppenheimer/shared/schemas/profile';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { ProfileEntity } from '../profile.entity';
import type { ProfileRepository } from '../profile.repository';
import { ProfileService } from '../profile.service';

function blob(type: string, size: number): Blob {
  // A real Blob of the right size would allocate megabytes for the ceiling
  // test; only `type` and `size` are read.
  return { type, size } as Blob;
}

const AT = new Date('2026-01-01T00:00:00Z');
const PROFILE = new ProfileEntity(
  'user-1',
  'adri@example.com',
  'Adri',
  'Rodrigo',
  null,
  null,
  null,
  null,
  'owner',
  true,
  false,
  AT,
  AT,
);

describe('ProfileService', () => {
  let repository: { [Method in keyof ProfileRepository]: Mock<ProfileRepository[Method]> };
  let service: ProfileService;

  beforeEach(() => {
    repository = {
      get: vi.fn<ProfileRepository['get']>().mockResolvedValue(PROFILE),
      update: vi.fn<ProfileRepository['update']>().mockResolvedValue(PROFILE),
      uploadAvatar: vi.fn<ProfileRepository['uploadAvatar']>().mockResolvedValue(PROFILE),
      deleteAvatar: vi.fn<ProfileRepository['deleteAvatar']>().mockResolvedValue(PROFILE),
      changePassword: vi.fn<ProfileRepository['changePassword']>().mockResolvedValue(),
      changeEmail: vi.fn<ProfileRepository['changeEmail']>().mockResolvedValue(),
      deleteAccount: vi.fn<ProfileRepository['deleteAccount']>().mockResolvedValue(),
      getSessions: vi.fn<ProfileRepository['getSessions']>().mockResolvedValue([]),
      revokeSession: vi.fn<ProfileRepository['revokeSession']>().mockResolvedValue(),
      revokeOtherSessions: vi.fn<ProfileRepository['revokeOtherSessions']>().mockResolvedValue(),
    };
    service = new ProfileService(repository);
  });

  describe('uploadAvatar', () => {
    it('uploads an accepted image', async () => {
      const file = blob('image/png', 1024);

      await service.uploadAvatar(file);

      expect(repository.uploadAvatar).toHaveBeenCalledWith(file);
    });

    it('rejects an unaccepted type without spending the upload', async () => {
      const error = await service
        .uploadAvatar(blob('application/pdf', 1024))
        .catch((e) => e as AppError);

      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('PROFILE_CLIENT_010');
      expect(repository.uploadAvatar).not.toHaveBeenCalled();
    });

    it('rejects an image over the ceiling without spending the upload', async () => {
      const error = await service
        .uploadAvatar(blob('image/png', AVATAR_MAX_BYTES + 1))
        .catch((e) => e as AppError);

      expect((error as AppError).code).toBe('PROFILE_CLIENT_011');
      expect(repository.uploadAvatar).not.toHaveBeenCalled();
    });

    it('accepts an image exactly at the ceiling', async () => {
      await service.uploadAvatar(blob('image/webp', AVATAR_MAX_BYTES));

      expect(repository.uploadAvatar).toHaveBeenCalled();
    });

    it('rejects a file with no type at all', async () => {
      // Some pickers hand back an empty MIME type; that must not slip through
      // the allowlist check.
      await expect(service.uploadAvatar(blob('', 10))).rejects.toBeInstanceOf(AppError);
    });
  });
});
