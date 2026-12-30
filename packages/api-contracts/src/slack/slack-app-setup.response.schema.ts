import { absoluteUrlSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** What creating a bot's Slack app takes: where its events go, and Slack's "Create an app" with the manifest filled in. */
export const slackAppSetupResponseSchema = z
  .object({
    eventsUrl: absoluteUrlSchema.meta({
      description: 'The address Slack sends the app’s events to: this bot’s.',
      example: 'https://api.example.com/api/v1/slack/events?bot=9f1c…',
    }),
    createUrl: absoluteUrlSchema.meta({
      description: 'Opens Slack’s "Create an app" with the manifest below filled in.',
    }),
    manifest: z
      .string()
      .meta({ description: 'The app’s manifest, as JSON: its name, scopes and events.' }),
  })
  .meta({ id: 'SlackAppSetupResponseDto' });
