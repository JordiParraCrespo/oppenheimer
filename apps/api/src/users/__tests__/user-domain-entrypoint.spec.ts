/**
 * Proves the users domain, built on `@oppenheimer/backend-ddd/domain`, changed
 * no identity: the events, value objects and errors it builds are the very
 * classes the ddd root exports, so the outbox, the event handlers and the
 * exception filter, which import from the root, still recognise them. That the
 * domain loads that entrypoint and not the root is `domain-loads-ddd-domain`
 * in `.dependency-cruiser.cjs`, proved by `src/__tests__/domain-ddd-entrypoint.spec.ts`.
 */
import * as dddRoot from '@oppenheimer/backend-ddd';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { UserDeactivatedDomainEvent } from '../domain/events/user-deactivated.domain-event';
import { UserDeletedDomainEvent } from '../domain/events/user-deleted.domain-event';
import { UserEntity } from '../domain/user.entity';
import { Email } from '../domain/value-objects/email.value-object';
import { Username } from '../domain/value-objects/username.value-object';

const NOW = new Date('2027-01-01T12:00:00.000Z');

function makeUser(isActive = true): UserEntity {
  return UserEntity.create({
    id: testId('user-uuid'),
    props: {
      email: new Email({ value: 'adri@example.com' }),
      firstName: 'Adri',
      lastName: 'Rodrigo',
      phone: null,
      jobTitle: null,
      username: null,
      avatarUrl: null,
      role: 'user',
      isActive,
      emailVerified: true,
      banned: false,
      banExpires: null,
    },
  });
}

describe('the users domain', () => {
  it('raises events that are the root DomainEvent, named for the handlers that subscribe', () => {
    const user = makeUser();
    user.updateProfile({ isActive: false }, NOW);
    user.delete();

    const [deactivated, deleted] = user.domainEvents;
    expect(deactivated).toBeInstanceOf(UserDeactivatedDomainEvent);
    expect(deactivated).toBeInstanceOf(dddRoot.DomainEvent);
    expect(deactivated?.constructor.name).toBe('UserDeactivatedDomainEvent');
    expect(deleted).toBeInstanceOf(UserDeletedDomainEvent);
    expect(deleted).toBeInstanceOf(dddRoot.DomainEvent);
    expect(deleted?.constructor.name).toBe('UserDeletedDomainEvent');
    expect((deleted as UserDeletedDomainEvent).email).toBe('adri@example.com');
    expect(deleted?.aggregateId).toBe('user-uuid');
  });

  it('raises no deactivation for an account that was already inactive', () => {
    const user = makeUser(false);
    user.updateProfile({ isActive: false }, NOW);

    expect(user.domainEvents).toEqual([]);
  });

  it('builds value objects and an aggregate from the root base classes', () => {
    const user = makeUser();

    expect(user).toBeInstanceOf(dddRoot.AggregateRoot);
    expect(new Email({ value: 'adri@example.com' })).toBeInstanceOf(dddRoot.ValueObject);
    expect(Username.from(' Adri ')).toBeInstanceOf(dddRoot.ValueObject);
  });

  it('refuses invalid input with the root exception classes', () => {
    expect(() => new Email({ value: 'not-an-email' })).toThrow(dddRoot.ArgumentInvalidException);
    expect(() => Username.from('ad--ri')).toThrow(dddRoot.ArgumentInvalidException);
    expect(() => makeUser().updateProfile({ username: 'adri_parra' }, NOW)).toThrow(
      dddRoot.ArgumentInvalidException,
    );
    expect(() => makeUser().updateProfile({ firstName: '' }, NOW)).toThrow(
      dddRoot.ArgumentNotProvidedException,
    );
  });
});
