import {
  gmailConnectionResponseSchema,
  gmailConnectStartResponseSchema,
  gmailWatchResponseSchema,
} from '@oppenheimer/api-contracts/mail';
import { createZodDto } from 'nestjs-zod';

/**
 * How the minute's poll last read the account for the routines watching it:
 * health apart from what any routine did, and nothing of the mail itself.
 */
export class GmailWatchResponseDto extends createZodDto(gmailWatchResponseSchema) {}

/** One of the caller's Gmail accounts, as Settings lists it. Never the token. */
export class GmailConnectionResponseDto extends createZodDto(gmailConnectionResponseSchema) {}

/** Where Connect Gmail sends the browser. */
export class GmailConnectStartResponseDto extends createZodDto(gmailConnectStartResponseSchema) {}
