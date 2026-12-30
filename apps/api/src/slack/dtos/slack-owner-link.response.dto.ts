import { slackOwnerLinkResponseSchema } from '@oppenheimer/api-contracts/slack';
import { createZodDto } from 'nestjs-zod';

/** A one-time code that records whoever sends it to the app in Slack as its owner. */
export class SlackOwnerLinkResponseDto extends createZodDto(slackOwnerLinkResponseSchema) {}
