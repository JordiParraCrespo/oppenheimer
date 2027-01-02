import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { UserEntity } from '../../users/domain/user.entity';
import { Email } from '../../users/domain/value-objects/email.value-object';
import { ProfileMapper } from '../database/profile.mapper';
import type { SessionRecord } from '../database/session.repository.port';
import { UserSettingsOrmEntity } from '../database/user-settings.orm-entity';
import { UserSettingsEntity } from '../domain/user-settings.entity';
import { ProfileResponseMapper } from '../dtos/profile-response.mapper';

function makeUser() {
  return UserEntity.create({
    id: testId('user-uuid'),
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-02-01'),
    props: {
      email: new Email({ value: 'adri@example.com' }),
      firstName: 'Adri',
      lastName: 'Rodrigo',
      phone: '+34 600 123 456',
      jobTitle: 'Founder',
      username: null,
      avatarUrl: 'avatars/user-uuid.png',
      role: 'owner',
      isActive: true,
      emailVerified: true,
      banned: false,
      banExpires: null,
    },
  });
}

function makeSession(overrides: Partial<SessionRecord> = {}): SessionRecord {
  return {
    id: 'session-1',
    ipAddress: '10.0.0.1',
    userAgent: 'Chrome',
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-02'),
    expiresAt: new Date('2026-03-01'),
    ...overrides,
  };
}

describe('ProfileMapper', () => {
  const mapper = new ProfileMapper();
  const responseMapper = new ProfileResponseMapper();

  describe('settings', () => {
    it('round-trips an aggregate through persistence', () => {
      const settings = UserSettingsEntity.create({
        id: testId('user-uuid'),
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-02'),
        props: {
          theme: 'dark',
          locale: 'en',
          density: 'compact',
          weeklyDigest: false,
          productUpdates: true,
          claudeRemoteControl: true,
          attentionIdleSeconds: 120,
        },
      });

      const record = mapper.toPersistence(settings);
      // Timestamps are database-managed columns, so they are not written back.
      record.createdAt = settings.createdAt;
      record.updatedAt = settings.updatedAt;

      expect(mapper.toDomain(record).getProps()).toEqual(settings.getProps());
    });

    it('maps a record to the response shape', () => {
      const record = new UserSettingsOrmEntity();
      record.userId = testId('user-uuid');
      record.theme = 'light';
      record.locale = 'es';
      record.density = 'comfortable';
      record.weeklyDigest = true;
      record.productUpdates = false;
      record.attentionIdleSeconds = 90;
      record.createdAt = new Date('2026-01-01');
      record.updatedAt = new Date('2026-01-02');

      expect(responseMapper.toResponse(mapper.toDomain(record))).toEqual({
        userId: 'user-uuid',
        theme: 'light',
        locale: 'es',
        density: 'comfortable',
        weeklyDigest: true,
        productUpdates: false,
        attentionIdleSeconds: 90,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z',
      });
    });
  });

  describe('toProfileResponse', () => {
    it('takes the avatar URL from the caller, not the stored key', () => {
      const dto = responseMapper.toProfileResponse({
        user: makeUser(),
        avatarUrl: 'https://cdn.example.com/a.png?sig=1',
      });

      expect(dto.avatarUrl).toBe('https://cdn.example.com/a.png?sig=1');
    });

    it('carries the contact details the user directory withholds', () => {
      const dto = responseMapper.toProfileResponse({ user: makeUser(), avatarUrl: null });

      expect(dto).toMatchObject({
        id: 'user-uuid',
        email: 'adri@example.com',
        firstName: 'Adri',
        lastName: 'Rodrigo',
        phone: '+34 600 123 456',
        jobTitle: 'Founder',
        emailVerified: true,
      });
    });

    it('reports two-factor authentication as off', () => {
      expect(
        responseMapper.toProfileResponse({ user: makeUser(), avatarUrl: null }).twoFactorEnabled,
      ).toBe(false);
    });

    it('never falls back to the stored key when the caller resolved no URL', () => {
      expect(
        responseMapper.toProfileResponse({ user: makeUser(), avatarUrl: null }).avatarUrl,
      ).toBeNull();
    });
  });

  describe('toSessionResponse', () => {
    it.each([
      ['session-1', true],
      ['session-2', false],
      // The scoped-credential path has no device session — claiming one of the
      // user's real devices is "current" would offer the wrong affordance.
      [null, false],
    ])('with the request on session %s, marks it current: %s', (currentSessionId, current) => {
      expect(responseMapper.toSessionResponse(makeSession(), currentSessionId).current).toBe(
        current,
      );
    });

    it('never exposes the session token', () => {
      // The controller hands over the repository's `OwnedSession`, token included.
      const owned = { ...makeSession(), token: 'secret-token' };
      const dto = responseMapper.toSessionResponse(owned, null);

      expect(Object.keys(dto)).not.toContain('token');
    });
  });
});
