import { z } from 'zod';
import { uuidSchema } from './scalars.js';

/**
 * Each business id has a type of its own, so a project's id cannot be passed
 * where a user's is expected although both are uuids. The brand exists only for
 * the compiler: on the wire, in the database and in a log the id stays a string,
 * and a branded id is accepted wherever a string is.
 *
 * A string becomes an id in one of three places, and never by a cast: a schema
 * below parses it, a route or a column declares it, or `newId()`
 * (`@oppenheimer/backend-ddd/domain`) makes it.
 */

/** An account (`user.id`). An id a chat app or a git host gave a person is not one. */
export const userIdSchema = uuidSchema.brand<'UserId'>();
export type UserId = z.output<typeof userIdSchema>;

/** A workspace, which is an `organization` row. */
export const organizationIdSchema = uuidSchema.brand<'OrganizationId'>();
export type OrganizationId = z.output<typeof organizationIdSchema>;

export const projectIdSchema = uuidSchema.brand<'ProjectId'>();
export type ProjectId = z.output<typeof projectIdSchema>;

export const botIdSchema = uuidSchema.brand<'BotId'>();
export type BotId = z.output<typeof botIdSchema>;

/** A work session. A sign-in's session and an agent's own session id are not one. */
export const sessionIdSchema = uuidSchema.brand<'SessionId'>();
export type SessionId = z.output<typeof sessionIdSchema>;

export const hostIdSchema = uuidSchema.brand<'HostId'>();
export type HostId = z.output<typeof hostIdSchema>;

export const automationIdSchema = uuidSchema.brand<'AutomationId'>();
export type AutomationId = z.output<typeof automationIdSchema>;

export const taskIdSchema = uuidSchema.brand<'TaskId'>();
export type TaskId = z.output<typeof taskIdSchema>;
