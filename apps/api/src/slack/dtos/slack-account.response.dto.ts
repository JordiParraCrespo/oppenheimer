import {
  slackAccountPageResponseSchema,
  slackAccountResponseSchema,
} from '@oppenheimer/api-contracts/slack';
import { createZodDto } from 'nestjs-zod';

/** A bot's connected Slack app, as its settings show it. Never its token or signing secret. */
export class SlackAccountResponseDto extends createZodDto(slackAccountResponseSchema) {}

/** One page of a person’s Slack apps, oldest first. */
export class SlackAccountPageResponseDto extends createZodDto(slackAccountPageResponseSchema) {}
