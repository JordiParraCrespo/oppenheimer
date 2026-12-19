import { z } from 'zod';
import { calendarDateSchema } from './task.schema.js';

/**
 * A paid plan the person keeps (Claude Max, ChatGPT Pro, a coding plan),
 * entered by hand: no agent reports what it is billed. Wall-clock dates, like
 * a task's due date. The first charge is the anchor every renewal is counted
 * from, so a stored row never goes stale as the days pass.
 */

export const SUBSCRIPTION_NAME_MAX = 80;
/** A price in minor units (cents); a million dollars a cycle is past any plan. */
export const SUBSCRIPTION_PRICE_MAX_CENTS = 100_000_000;
/** How many plans a workspace keeps; a list past it is a mistake, not a budget. */
export const SUBSCRIPTIONS_MAX = 100;

export const SUBSCRIPTION_CYCLES = ['monthly', 'yearly'] as const;
export type SubscriptionCycle = (typeof SUBSCRIPTION_CYCLES)[number];

/** ISO 4217, upper case. */
export const currencyCodeSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{3}$/)
  .transform((value) => value.toUpperCase());

const nameSchema = z.string().trim().min(1).max(SUBSCRIPTION_NAME_MAX);
const priceSchema = z.number().int().min(0).max(SUBSCRIPTION_PRICE_MAX_CENTS);

function endsAfterStart(value: { startedOn?: string; endsOn?: string | null }): boolean {
  return !value.startedOn || !value.endsOn || value.endsOn >= value.startedOn;
}

/** `POST /subscriptions`. */
export const createSubscriptionSchema = z
  .object({
    name: nameSchema,
    priceCents: priceSchema,
    currency: currencyCodeSchema,
    cycle: z.enum(SUBSCRIPTION_CYCLES),
    /** The day of the first charge; each renewal falls on the same day of the month. */
    startedOn: calendarDateSchema,
    /** Cancelled: the last day of the plan. No renewal falls after it. */
    endsOn: calendarDateSchema.nullable().optional(),
  })
  .refine(endsAfterStart, { path: ['endsOn'], params: { i18nKey: 'validation.endBeforeStart' } });

export type CreateSubscriptionDto = z.infer<typeof createSubscriptionSchema>;

/** `PATCH /subscriptions/{id}`: what is sent is checked with what is kept. */
export const updateSubscriptionSchema = z
  .object({
    name: nameSchema.optional(),
    priceCents: priceSchema.optional(),
    currency: currencyCodeSchema.optional(),
    cycle: z.enum(SUBSCRIPTION_CYCLES).optional(),
    startedOn: calendarDateSchema.optional(),
    endsOn: calendarDateSchema.nullable().optional(),
  })
  .refine(endsAfterStart, { path: ['endsOn'], params: { i18nKey: 'validation.endBeforeStart' } });

export type UpdateSubscriptionDto = z.infer<typeof updateSubscriptionSchema>;
