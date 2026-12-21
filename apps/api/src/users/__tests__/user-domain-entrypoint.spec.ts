/**
 * Keeps the users domain on `@oppenheimer/backend-ddd/domain`, the entrypoint
 * that loads neither Nest nor TypeORM. The regression it catches is a domain
 * file importing the `@oppenheimer/backend-ddd` root again, which brings
 * TypeORM in with `AggregateRoot` or `ValueObject`. It also proves the switch
 * changed no identity: the events, value objects and errors the domain builds
 * are the very classes the root exports, so the outbox, the event handlers
 * and the exception filter, which import from the root, still recognise them.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import * as dddRoot from '@oppenheimer/backend-ddd';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { UserDeactivatedDomainEvent } from '../domain/events/user-deactivated.domain-event';
import { UserDeletedDomainEvent } from '../domain/events/user-deleted.domain-event';
import { UserEntity } from '../domain/user.entity';
import { Email } from '../domain/value-objects/email.value-object';
import { Username } from '../domain/value-objects/username.value-object';

const DOMAIN_DIR = resolve(__dirname, '../domain');
const ALLOWED_PACKAGES = ['@oppenheimer/backend-ddd/domain', '@oppenheimer/shared'];

function domainSources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return domainSources(path);
    return entry.name.endsWith('.ts') ? [path] : [];
  });
}

function packageImports(file: string): string[] {
  return ts
    .preProcessFile(readFileSync(file, 'utf8'), true, false)
    .importedFiles.map((imported) => imported.fileName)
    .filter((specifier) => !specifier.startsWith('.') && !specifier.startsWith('node:'));
}

function makeUser(isActive = true): UserEntity {
  return UserEntity.create({
    id: 'user-uuid',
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
  const sources = domainSources(DOMAIN_DIR).map((file) => [relative(DOMAIN_DIR, file), file]);

  it('is read from every file under domain/', () => {
    expect(sources.map(([name]) => name).sort()).toEqual([
      'events/user-deactivated.domain-event.ts',
      'events/user-deleted.domain-event.ts',
      'user.entity.ts',
      'user.errors.ts',
      'value-objects/email.value-object.ts',
      'value-objects/username.value-object.ts',
    ]);
  });

  it.each(sources)(
    '%s imports no package but @oppenheimer/backend-ddd/domain and @oppenheimer/shared',
    (_name, file) => {
      expect(packageImports(file).filter((name) => !ALLOWED_PACKAGES.includes(name))).toEqual([]);
    },
  );

  it('raises events that are the root DomainEvent, named for the handlers that subscribe', () => {
    const user = makeUser();
    user.updateProfile({ isActive: false });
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
    user.updateProfile({ isActive: false });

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
    expect(() => makeUser().updateProfile({ username: 'adri_parra' })).toThrow(
      dddRoot.ArgumentInvalidException,
    );
    expect(() => makeUser().updateProfile({ firstName: '' })).toThrow(
      dddRoot.ArgumentNotProvidedException,
    );
  });
});
