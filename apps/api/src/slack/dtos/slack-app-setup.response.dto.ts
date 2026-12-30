import { slackAppSetupResponseSchema } from '@oppenheimer/api-contracts/slack';
import { createZodDto } from 'nestjs-zod';

/** What creating a bot's Slack app takes: where its events go, and Slack's "Create an app" with the manifest filled in. */
export class SlackAppSetupResponseDto extends createZodDto(slackAppSetupResponseSchema) {}
