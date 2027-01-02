import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId } from '@oppenheimer/shared';

/**
 * Open an artifact's public link. The person shares any page of their
 * workspace; a bot (`botId`) only one it published.
 */
export class ShareArtifactCommand extends CommandBase {
  /** The request's workspace; null when it acts in none. */
  readonly organizationId: OrganizationId | null;
  readonly artifactId: string;
  /** The bot that asks, held to its own pages; null for the person. */
  readonly botId: BotId | null;
  /** The page's revision when the share was decided (a bot's card); null to share it as it is. */
  readonly revision: string | null;
  /**
   * The bot approval this share carries out (a bot's card); null for the
   * person. One approval opens one link: run again after the person stopped
   * it, it opens nothing.
   */
  readonly approvalId: string | null;

  constructor(props: CommandProps<ShareArtifactCommand>) {
    super(props);
    this.organizationId = props.organizationId;
    this.artifactId = props.artifactId;
    this.botId = props.botId;
    this.revision = props.revision;
    this.approvalId = props.approvalId;
  }
}
