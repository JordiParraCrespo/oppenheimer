import { GMAIL_WATCH_FAILURES, GMAIL_WATCH_STATES } from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/**
 * How the minute's poll last read the account for the routines watching it:
 * health apart from what any routine did, and nothing of the mail itself.
 */
export const gmailWatchResponseSchema = z
  .object({
    state: z.enum(GMAIL_WATCH_STATES).meta({
      description:
        '`ok`, `unchecked` before any read, `disconnected` when Google dropped the grant, `failing` when the latest read failed, `history_reset` when Gmail no longer kept the history the poll stood on in the last day.',
    }),
    checkedAt: instantSchema
      .nullable()
      .optional()
      .meta({ description: 'The last read of the mailbox that worked; null until one has.' }),
    failedAt: instantSchema.nullable().optional().meta({
      description:
        'The last read that failed, kept after a later one works; null until one has failed.',
    }),
    failure: z
      .enum(GMAIL_WATCH_FAILURES)
      .nullable()
      .optional()
      .meta({ description: 'Why that read failed; null until one has failed.' }),
    historyResetAt: instantSchema.nullable().optional().meta({
      description:
        'The last time the poll had to start again from now; mail from the gap woke nothing. Null when it never had to.',
    }),
  })
  .meta({ id: 'GmailWatchResponseDto' });

/** One of the caller's Gmail accounts, as Settings lists it. Never the token. */
export const gmailConnectionResponseSchema = z
  .object({
    id: uuidSchema,
    accountEmail: z.string().meta({ example: 'ana@gmail.com' }),
    label: z.string().meta({
      description: 'What the person and their bots call the account.',
      example: 'Personal',
    }),
    status: z.enum(['active', 'revoked']).meta({
      description: '`revoked` when Google dropped the grant: the account offers Reconnect.',
    }),
    disconnectedAt: instantSchema
      .nullable()
      .meta({ description: 'When Google dropped the grant. Null while the account is active.' }),
    connectedAt: instantSchema.meta({ description: 'When it was first connected.' }),
    watch: gmailWatchResponseSchema,
  })
  .meta({ id: 'GmailConnectionResponseDto' });

/** Where Connect Gmail sends the browser. */
export const gmailConnectStartResponseSchema = z
  .object({
    url: z.string().meta({ description: 'Google’s consent page, carrying the single-use state.' }),
    expiresAt: instantSchema,
  })
  .meta({ id: 'GmailConnectStartResponseDto' });
