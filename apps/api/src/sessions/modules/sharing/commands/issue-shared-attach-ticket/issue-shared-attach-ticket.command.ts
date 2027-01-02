import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { ResourceScope } from '@oppenheimer/shared';
import type { SessionShareViewer } from '../../domain/session-share.entity';

export class IssueSharedAttachTicketCommand extends CommandBase {
  readonly slug: string;
  readonly viewer: SessionShareViewer | null;
  /** What the credential they came with is pinned to; undefined for a browser session. */
  readonly resourceScope: ResourceScope | undefined;

  constructor(props: CommandProps<IssueSharedAttachTicketCommand>) {
    super(props);
    this.slug = props.slug;
    this.viewer = props.viewer;
    this.resourceScope = props.resourceScope;
  }
}
