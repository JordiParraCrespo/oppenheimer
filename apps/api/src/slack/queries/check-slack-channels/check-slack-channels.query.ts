import { QueryBase } from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId } from '@oppenheimer/shared';

/**
 * Whether a bot's own Slack app can read each of `channels`: what a routine
 * watching them is checked by when it is saved, and when a run one of their
 * messages fired starts. A system read: the caller has already decided the
 * bot is the owner's, and the app is looked up by the bot, in its workspace.
 */
export class CheckSlackChannelsQuery extends QueryBase {
  readonly organizationId: OrganizationId;
  readonly botId: BotId;
  readonly channels: readonly string[];

  constructor(props: {
    organizationId: OrganizationId;
    botId: BotId;
    channels: readonly string[];
  }) {
    super();
    this.organizationId = props.organizationId;
    this.botId = props.botId;
    this.channels = props.channels;
  }
}
