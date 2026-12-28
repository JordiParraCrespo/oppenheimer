import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { nullableEnum } from '@oppenheimer/backend-core';
import {
  GMAIL_WATCH_FAILURES,
  GMAIL_WATCH_STATES,
  type GmailWatchFailure,
  type GmailWatchState,
} from '@oppenheimer/shared';

/**
 * How the minute's poll last read the account for the routines watching it:
 * health apart from what any routine did, and nothing of the mail itself.
 */
export class GmailWatchResponseDto {
  @ApiProperty({
    enum: GMAIL_WATCH_STATES,
    description:
      '`ok`, `unchecked` before any read, `disconnected` when Google dropped the grant, `failing` when the latest read failed, `history_reset` when Gmail no longer kept the history the poll stood on in the last day.',
  })
  state!: GmailWatchState;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  checkedAt!: string | null;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  failedAt!: string | null;

  @ApiPropertyOptional(nullableEnum(GMAIL_WATCH_FAILURES))
  failure!: GmailWatchFailure | null;

  @ApiPropertyOptional({
    type: String,
    format: 'date-time',
    nullable: true,
    description:
      'The last time the poll had to start again from now; mail from the gap woke nothing.',
  })
  historyResetAt!: string | null;
}

/** One of the caller's Gmail accounts, as Settings lists it. Never the token. */
export class GmailConnectionResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'ana@gmail.com' })
  accountEmail!: string;

  @ApiProperty({
    example: 'Personal',
    description: 'What the person and their bots call the account.',
  })
  label!: string;

  @ApiProperty({
    enum: ['active', 'revoked'],
    description: '`revoked` when Google dropped the grant: the account offers Reconnect.',
  })
  status!: 'active' | 'revoked';

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'When Google dropped the grant. Null while the account is active.',
  })
  disconnectedAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time', description: 'When it was first connected.' })
  connectedAt!: string;

  @ApiProperty({ type: GmailWatchResponseDto })
  watch!: GmailWatchResponseDto;
}

/** Where Connect Gmail sends the browser. */
export class GmailConnectStartResponseDto {
  @ApiProperty({ description: 'Google’s consent page, carrying the single-use state.' })
  url!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  expiresAt!: string;
}
