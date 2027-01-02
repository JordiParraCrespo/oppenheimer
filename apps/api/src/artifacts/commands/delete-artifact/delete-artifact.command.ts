import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { OrganizationId } from '@oppenheimer/shared';

export class DeleteArtifactCommand extends CommandBase {
  /** The request's workspace; null when it acts in none. */
  readonly organizationId: OrganizationId | null;
  readonly artifactId: string;

  constructor(props: CommandProps<DeleteArtifactCommand>) {
    super(props);
    this.organizationId = props.organizationId;
    this.artifactId = props.artifactId;
  }
}
