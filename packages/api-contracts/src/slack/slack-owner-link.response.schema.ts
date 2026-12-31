import { SLACK_OWNER_LINK_TTL_MINUTES } from '@oppenheimer/shared';
import { absoluteUrlSchema, instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** A one-time code that records whoever sends it to the app in Slack as its owner. */
export const slackOwnerLinkResponseSchema = z
  .object({
    message: z
      .string()
      .meta({ description: 'What to send the app in its DM.', example: 'link Q2xhdWRlIHdh' }),
    url: absoluteUrlSchema.meta({
      description: 'Opens the app’s direct messages in Slack.',
      example: 'https://slack.com/app_redirect?channel=U0123ABCD&team=T0123ABCD',
    }),
    expiresAt: instantSchema.meta({
      description: `When the code stops working: ${SLACK_OWNER_LINK_TTL_MINUTES} minutes after it was made.`,
    }),
  })
  .meta({ id: 'SlackOwnerLinkResponseDto' });
