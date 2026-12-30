import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';

/** Reads one pull request a webhook named from GitHub again, for one workspace that watches its repository. */
export class RefreshPullRequestCommand extends CommandBase {
  readonly organizationId: string;
  readonly githubRepoId: number;
  readonly number: number;

  constructor(props: CommandProps<RefreshPullRequestCommand>) {
    super(props);
    this.organizationId = props.organizationId;
    this.githubRepoId = props.githubRepoId;
    this.number = props.number;
  }
}
