import { heyApiSdk, type UserSessionPageResponseDto } from '@oppenheimer/api-client';
import { AppError, type SdkResult } from '@oppenheimer/frontend-core/kernel';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ok, refused } from '../../../__tests__/sdk-answers';
import { ProfileRepository } from '../profile.repository';

// Typed as `unwrap` reads an answer, where the body may be missing: the
// generated signature promises one with every success.
const findProfileSessionsPage = vi.hoisted(() =>
  vi.fn<() => Promise<SdkResult<UserSessionPageResponseDto>>>(),
);

vi.mock('@oppenheimer/api-client', () => ({
  heyApiSdk: {
    getProfile: vi.fn(),
    updateProfile: vi.fn(),
    uploadAvatar: vi.fn(),
    deleteAvatar: vi.fn(),
    changePassword: vi.fn(),
    changeEmail: vi.fn(),
    deleteOwnAccount: vi.fn(),
    findProfileSessionsPage,
    revokeProfileSession: vi.fn(),
    revokeOtherSessions: vi.fn(),
  },
}));

const PROFILE = {
  id: 'user-1',
  email: 'adri@example.com',
  firstName: 'Adri',
  lastName: 'Rodrigo',
  phone: '+34 600 123 456',
  jobTitle: 'Founder',
  username: 'adri',
  avatarUrl: 'https://cdn.example.com/a.png',
  role: 'owner',
  emailVerified: true,
  twoFactorEnabled: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-02-01T00:00:00.000Z',
};

describe('ProfileRepository', () => {
  let repository: ProfileRepository;

  beforeEach(() => {
    vi.clearAllMocks();
    repository = new ProfileRepository();
  });

  it('maps the profile response onto the entity', async () => {
    vi.mocked(heyApiSdk.getProfile).mockResolvedValue(ok(PROFILE));

    const profile = await repository.get();

    expect(profile.fullName).toBe('Adri Rodrigo');
    expect(profile.initials).toBe('AR');
    expect(profile.phone).toBe('+34 600 123 456');
    expect(profile.username).toBe('adri');
    expect(profile.twoFactorEnabled).toBe(false);
    expect(profile.createdAt).toEqual(new Date('2026-01-01T00:00:00.000Z'));
  });

  // The API pages sessions by sign-in; the devices list opens with the one in
  // use, so a browser signed in long ago and seen a minute ago comes first.
  it('maps a session’s updatedAt onto lastSeenAt, and puts the last seen first', async () => {
    const session = (id: string, createdAt: string, updatedAt: string) => ({
      id,
      ipAddress: '10.0.0.1',
      userAgent: 'Chrome',
      current: true,
      createdAt,
      updatedAt,
      expiresAt: '2026-03-01T00:00:00.000Z',
    });
    findProfileSessionsPage.mockResolvedValue(
      ok({
        data: [
          session('newer', '2026-01-02T00:00:00.000Z', '2026-01-02T00:00:00.000Z'),
          session('in-use', '2026-01-01T00:00:00.000Z', '2026-02-01T00:00:00.000Z'),
        ],
        meta: { limit: 100, nextCursor: null, total: 2 },
      }),
    );

    const sessions = await repository.getSessions();

    expect(sessions.map(({ id }) => id)).toEqual(['in-use', 'newer']);
    expect(sessions[0].lastSeenAt).toEqual(new Date('2026-02-01T00:00:00.000Z'));
    expect(sessions[0].current).toBe(true);
  });

  it('treats an absent body as a failed read, not an empty list', async () => {
    findProfileSessionsPage.mockResolvedValue({ response: new Response() });

    const error = await repository.getSessions().catch((e) => e as AppError);

    expect((error as AppError).code).toBe('PROFILE_CLIENT_008');
  });

  it('maps a transport failure onto its declared error', async () => {
    vi.mocked(heyApiSdk.getProfile).mockRejectedValue(new Error('network down'));

    const error = await repository.get().catch((e) => e as AppError);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('PROFILE_CLIENT_001');
  });

  it('sends the avatar as a multipart file field', async () => {
    vi.mocked(heyApiSdk.uploadAvatar).mockResolvedValue(ok(PROFILE));
    const file = { type: 'image/png', size: 10 } as Blob;

    await repository.uploadAvatar(file);

    expect(heyApiSdk.uploadAvatar).toHaveBeenCalledWith({ body: { file } });
  });

  it('asks for the email change with the new address', async () => {
    vi.mocked(heyApiSdk.changeEmail).mockResolvedValue(ok(undefined));

    await repository.changeEmail({ newEmail: 'new@example.com' });

    expect(heyApiSdk.changeEmail).toHaveBeenCalledWith({ body: { newEmail: 'new@example.com' } });
  });

  it('keeps the problem the API sent when deleting the account is refused', async () => {
    vi.mocked(heyApiSdk.deleteOwnAccount).mockResolvedValue(
      refused(400, {
        type: 'https://oppenheimer.dev/errors#user_003',
        title: 'The confirmation does not match your email address',
        code: 'USER_003',
      }),
    );

    const error = await repository
      .deleteAccount({ confirmation: 'nope' })
      .catch((e) => e as AppError);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('USER_003');
  });
});
