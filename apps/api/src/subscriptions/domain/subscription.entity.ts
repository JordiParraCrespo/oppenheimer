import { randomUUID } from 'node:crypto';
import { storableText } from '@oppenheimer/backend-core';
import {
  AggregateRoot,
  ArgumentInvalidException,
  type CreateEntityProps,
} from '@oppenheimer/backend-ddd';
import {
  SUBSCRIPTION_CYCLES,
  SUBSCRIPTION_NAME_MAX,
  SUBSCRIPTION_PRICE_MAX_CENTS,
  type SubscriptionCycle,
} from '@oppenheimer/shared';
import { SubscriptionChangedDomainEvent } from './events/subscription-changed.domain-event';

export interface SubscriptionProps {
  organizationId: string;
  name: string;
  /** Minor units of `currency`. */
  priceCents: number;
  /** ISO 4217, upper case. */
  currency: string;
  cycle: SubscriptionCycle;
  /** `YYYY-MM-DD`: the first charge, which every renewal is counted from. */
  startedOn: string;
  /** `YYYY-MM-DD`: a cancelled plan's last day. */
  endsOn: string | null;
  createdByUserId: string | null;
}

export type SubscriptionEdit = Partial<
  Pick<SubscriptionProps, 'name' | 'priceCents' | 'currency' | 'cycle' | 'startedOn' | 'endsOn'>
>;

/** Whether a plan's last day, if it has one, is on or after its first charge. */
export function endsOnOrAfterStart(dates: { startedOn: string; endsOn: string | null }): boolean {
  return dates.endsOn === null || dates.endsOn >= dates.startedOn;
}

/**
 * A paid plan the person keeps, entered by hand, so Analytics can say what the
 * plans cost and when each renews. Renewals are computed from the first charge
 * (`@oppenheimer/shared/subscriptions`), never stored.
 */
export class SubscriptionEntity extends AggregateRoot<SubscriptionProps> {
  static create(create: CreateEntityProps<SubscriptionProps>): SubscriptionEntity {
    return new SubscriptionEntity(create);
  }

  static createNew(props: SubscriptionProps): SubscriptionEntity {
    const subscription = new SubscriptionEntity({
      id: randomUUID(),
      props: SubscriptionEntity.normalised(props),
    });
    subscription.announce('added');
    return subscription;
  }

  get organizationId(): string {
    return this.props.organizationId;
  }
  get name(): string {
    return this.props.name;
  }
  get priceCents(): number {
    return this.props.priceCents;
  }
  get currency(): string {
    return this.props.currency;
  }
  get cycle(): SubscriptionCycle {
    return this.props.cycle;
  }
  get startedOn(): string {
    return this.props.startedOn;
  }
  get endsOn(): string | null {
    return this.props.endsOn;
  }
  get createdByUserId(): string | null {
    return this.props.createdByUserId;
  }

  edit(changes: SubscriptionEdit): void {
    for (const [key, value] of Object.entries(changes)) {
      if (value !== undefined) Object.assign(this.props, { [key]: value });
    }
    Object.assign(this.props, SubscriptionEntity.normalised(this.props));
    this.setUpdatedAt(new Date());
    this.validate();
    this.announce('changed');
  }

  remove(): void {
    this.announce('removed');
  }

  public validate(): void {
    const { name, priceCents, currency, cycle } = this.props;
    if (!name || name.length > SUBSCRIPTION_NAME_MAX) {
      throw new ArgumentInvalidException('A subscription has a name');
    }
    if (
      !Number.isInteger(priceCents) ||
      priceCents < 0 ||
      priceCents > SUBSCRIPTION_PRICE_MAX_CENTS
    ) {
      throw new ArgumentInvalidException('A subscription’s price is out of range');
    }
    if (!/^[A-Z]{3}$/.test(currency)) {
      throw new ArgumentInvalidException('A subscription’s currency is an ISO 4217 code');
    }
    if (!SUBSCRIPTION_CYCLES.includes(cycle)) {
      throw new ArgumentInvalidException('A subscription renews monthly or yearly');
    }
    if (!endsOnOrAfterStart(this.props)) {
      throw new ArgumentInvalidException('A subscription ends after it starts');
    }
  }

  private announce(what: string): void {
    this.addEvent(
      new SubscriptionChangedDomainEvent({
        aggregateId: this.id,
        organizationId: this.props.organizationId,
        subscriptionId: this.id,
        reason: `subscription ${this.id}: ${what}`,
      }),
    );
  }

  /** NUL is stripped, since Postgres refuses it in text; the currency is upper case. */
  private static normalised<T extends Pick<SubscriptionProps, 'name' | 'currency'>>(props: T): T {
    return {
      ...props,
      name: storableText(props.name).trim(),
      currency: props.currency.trim().toUpperCase(),
    };
  }
}
