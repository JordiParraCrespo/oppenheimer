import {
  ArgumentInvalidException,
  ArgumentNotProvidedException,
  ArgumentOutOfRangeException,
} from './exceptions';
import { Guard } from './guard';
import { convertPropsToObject } from './utils';

export type AggregateID = string;

export interface BaseEntityProps<Id extends AggregateID = AggregateID> {
  id: Id;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateEntityProps<T, Id extends AggregateID = AggregateID> {
  id: Id;
  props: T;
  createdAt?: Date;
  updatedAt?: Date;
}

/**
 * Base class for domain entities. Entities have an identity and protect their
 * own invariants through `validate()`. They contain no persistence or
 * framework concerns. `Id` is the type of its id, where that id has one of its
 * own (`BotId`).
 */
export abstract class Entity<EntityProps, Id extends AggregateID = AggregateID> {
  protected readonly props: EntityProps;

  // Concrete (not a subclass field) so it is set once in the constructor and
  // never reset by a subclass field initializer under `useDefineForClassFields`.
  protected _id!: Id;

  private readonly _createdAt: Date;

  private _updatedAt: Date;

  constructor({ id, createdAt, updatedAt, props }: CreateEntityProps<EntityProps, Id>) {
    this.setId(id);
    this.validateProps(props);
    const now = Date.now();
    this._createdAt = new Date(createdAt?.getTime() ?? now);
    this._updatedAt = new Date(updatedAt?.getTime() ?? now);
    this.props = props;
    this.validate();
  }

  get id(): Id {
    return this._id;
  }

  /**
   * The timestamps are held as private copies and handed out as fresh ones: a
   * `Date` is mutable, so sharing one with a caller (the row it was mapped
   * from, a `now` passed to several entities, a reader of `getProps()`) would
   * let a `setTime` anywhere rewrite this entity's history.
   */
  get createdAt(): Date {
    return new Date(this._createdAt.getTime());
  }

  get updatedAt(): Date {
    return new Date(this._updatedAt.getTime());
  }

  /**
   * Records that the entity changed: now, or `at` when the domain method was
   * handed the time it acts at.
   */
  protected setUpdatedAt(at: Date = new Date()): void {
    this._updatedAt = new Date(at.getTime());
  }

  static isEntity(entity: unknown): entity is Entity<unknown> {
    return entity instanceof Entity;
  }

  public equals(object?: Entity<EntityProps, Id>): boolean {
    if (object === null || object === undefined) {
      return false;
    }
    if (this === object) {
      return true;
    }
    if (!Entity.isEntity(object)) {
      return false;
    }
    return this.id ? this.id === object.id : false;
  }

  /** Returns a frozen copy of the entity props plus base props. */
  public getProps(): EntityProps & BaseEntityProps<Id> {
    const propsCopy = {
      id: this._id,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
      ...this.props,
    };
    return Object.freeze(propsCopy);
  }

  /** Returns a plain, frozen object with nested value objects unpacked. */
  public toObject(): unknown {
    const plainProps = convertPropsToObject(this.props);
    const result = {
      id: this._id,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
      ...(plainProps as object),
    };
    return Object.freeze(result);
  }

  /** Called on construction and after mutations. */
  public abstract validate(): void;

  private setId(id: Id): void {
    if (Guard.isEmpty(id)) {
      throw new ArgumentNotProvidedException('Entity id should not be empty');
    }
    this._id = id;
  }

  private validateProps(props: EntityProps): void {
    const MAX_PROPS = 50;

    if (Guard.isEmpty(props)) {
      throw new ArgumentNotProvidedException('Entity props should not be empty');
    }
    if (typeof props !== 'object') {
      throw new ArgumentInvalidException('Entity props should be an object');
    }
    if (Object.keys(props as object).length > MAX_PROPS) {
      throw new ArgumentOutOfRangeException(
        `Entity props should not have more than ${MAX_PROPS} properties`,
      );
    }
  }
}
