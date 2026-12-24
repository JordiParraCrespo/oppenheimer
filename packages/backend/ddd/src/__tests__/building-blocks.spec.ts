import { describe, expect, it } from 'vitest';
import { AggregateRoot } from '../aggregate-root.base';
import { CommandBase } from '../command.base';
import { ArgumentNotProvidedException, NotFoundException } from '../exceptions';
import { Guard } from '../guard';
import { RequestContextService } from '../request-context.service';
import { ValueObject } from '../value-object.base';

class Email extends ValueObject<string> {
  protected validate(): void {}
}

class Address extends ValueObject<{ city: string; email: Email }> {
  protected validate(): void {}
}

class Person extends AggregateRoot<{
  name: string;
  address: Address;
  emails: Email[];
  bornAt: Date;
}> {
  validate(): void {}

  touch(at?: Date): void {
    this.setUpdatedAt(at);
  }
}

const person = (id = 'person-1') =>
  new Person({
    id,
    props: {
      name: 'Ada',
      address: new Address({ city: 'London', email: new Email({ value: 'ada@example.com' }) }),
      emails: [new Email({ value: 'a@example.com' })],
      bornAt: new Date('1815-12-10T00:00:00Z'),
    },
  });

describe('Entity.toObject', () => {
  it('unpacks value objects nested inside value objects and arrays, and keeps dates as dates', () => {
    const plain = person().toObject() as Record<string, unknown>;

    expect(plain.address).toEqual({ city: 'London', email: 'ada@example.com' });
    expect(plain.emails).toEqual(['a@example.com']);
    expect(plain.bornAt).toBeInstanceOf(Date);
    expect((plain.bornAt as Date).toISOString()).toBe('1815-12-10T00:00:00.000Z');
  });
});

describe('Entity', () => {
  it('refuses an entity with no identity', () => {
    expect(() => person('')).toThrow(ArgumentNotProvidedException);
    expect(() => person('   ')).toThrow(ArgumentNotProvidedException);
  });

  it('stamps updatedAt with now unless given the time', () => {
    const p = person();
    const at = new Date('2030-01-01T00:00:00Z');
    p.touch(at);
    expect(p.updatedAt).toEqual(at);
    const before = Date.now();
    p.touch();
    expect(p.updatedAt.getTime()).toBeGreaterThanOrEqual(before);
  });
});

describe('Entity timestamps', () => {
  const T1 = '2030-01-01T00:00:00.000Z';
  const T2 = '2031-06-15T12:00:00.000Z';
  const stamped = (createdAt?: Date, updatedAt?: Date) =>
    new Person({
      id: 'person-1',
      createdAt,
      updatedAt,
      props: {
        name: 'Ada',
        address: new Address({ city: 'London', email: new Email({ value: 'ada@example.com' }) }),
        emails: [],
        bornAt: new Date('1815-12-10T00:00:00Z'),
      },
    });

  it('keeps its timestamps when the caller mutates the Dates it was built from', () => {
    const createdAt = new Date(T1);
    const updatedAt = new Date(T1);
    const p = stamped(createdAt, updatedAt);

    createdAt.setTime(0);
    updatedAt.setTime(0);

    expect(p.createdAt.toISOString()).toBe(T1);
    expect(p.updatedAt.toISOString()).toBe(T1);
  });

  it('keeps createdAt and updatedAt apart when one Date is passed for both, or neither is', () => {
    const shared = new Date(T1);
    const given = stamped(shared, shared);
    given.touch(new Date(T2));
    expect(given.createdAt.toISOString()).toBe(T1);

    const defaulted = stamped();
    const createdBefore = defaulted.createdAt.getTime();
    defaulted.updatedAt.setTime(0);
    expect(defaulted.createdAt.getTime()).toBe(createdBefore);
  });

  it('keeps updatedAt when the caller mutates the Date it touched with', () => {
    const p = stamped(new Date(T1), new Date(T1));
    const at = new Date(T2);
    p.touch(at);

    at.setTime(0);

    expect(p.updatedAt.toISOString()).toBe(T2);
  });

  it('keeps its timestamps when a reader mutates what an accessor, getProps or toObject returned', () => {
    const p = stamped(new Date(T1), new Date(T2));

    p.createdAt.setTime(0);
    p.updatedAt.setTime(0);
    p.getProps().createdAt.setTime(0);
    p.getProps().updatedAt.setTime(0);
    const plain = p.toObject() as { createdAt: Date; updatedAt: Date };
    plain.createdAt.setTime(0);
    plain.updatedAt.setTime(0);

    expect(p.createdAt.toISOString()).toBe(T1);
    expect(p.updatedAt.toISOString()).toBe(T2);
  });

  it('hands out Dates equal by time to what it was given, and serializes them as ISO strings', () => {
    const p = stamped(new Date(T1), new Date(T2));

    expect(p.createdAt).toBeInstanceOf(Date);
    expect(p.createdAt).toEqual(new Date(T1));
    expect(p.getProps().updatedAt).toEqual(new Date(T2));
    expect(JSON.parse(JSON.stringify(p.toObject()))).toMatchObject({
      createdAt: T1,
      updatedAt: T2,
    });
    expect(JSON.parse(JSON.stringify(p.getProps()))).toMatchObject({
      createdAt: T1,
      updatedAt: T2,
    });
  });
});

describe('CommandBase', () => {
  class RefreshCommand extends CommandBase {}

  it('accepts a command with no payload', () => {
    const command = new RefreshCommand({});
    expect(command.id).toEqual(expect.any(String));
    expect(command.metadata.correlationId).toEqual(expect.any(String));
  });

  it('takes the correlation id from the request context', () => {
    const command = RequestContextService.run(
      { correlationId: 'corr-1' },
      () => new RefreshCommand({}),
    );
    expect(command.metadata.correlationId).toBe('corr-1');
  });
});

describe('Guard', () => {
  it('treats a whitespace-only string as empty', () => {
    expect(Guard.isEmpty('   ')).toBe(true);
    expect(Guard.isEmpty(' a ')).toBe(false);
    expect(Guard.isEmpty(0)).toBe(false);
  });

  it('answers false for the length of an empty value instead of throwing', () => {
    expect(Guard.lengthIsBetween('', 1, 3)).toBe(false);
    expect(Guard.lengthIsBetween('abc', 1, 3)).toBe(true);
    expect(Guard.lengthIsBetween([1, 2, 3, 4], 1, 3)).toBe(false);
  });
});

describe('ExceptionBase', () => {
  it('names itself after its class and serializes its status and a safe cause', () => {
    const cause = Object.assign(new Error('socket closed'), { secret: 'token' });
    const error = new ArgumentNotProvidedException('missing', cause);

    expect(error.name).toBe('ArgumentNotProvidedException');
    expect(error.toJSON()).toMatchObject({
      name: 'ArgumentNotProvidedException',
      code: 'GENERIC.ARGUMENT_NOT_PROVIDED',
      httpStatus: 400,
      cause: { name: 'Error', message: 'socket closed' },
    });
    expect(JSON.stringify(error.toJSON())).not.toContain('token');
  });

  it('keeps the default not-found message', () => {
    expect(new NotFoundException().message).toBe('Not found');
    expect(new NotFoundException().toJSON().cause).toBeUndefined();
  });
});

describe('RequestContextService.run', () => {
  it("returns the function's result, sync or async", async () => {
    expect(RequestContextService.run({ correlationId: 'c' }, () => 42)).toBe(42);
    await expect(
      RequestContextService.run({ correlationId: 'c' }, async () =>
        RequestContextService.getCorrelationId(),
      ),
    ).resolves.toBe('c');
  });
});
