import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { SkillInstallSource } from '../../application/skill-install.resolver';

export class InstallBotSkillCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly botId: string;
  readonly source: SkillInstallSource;
  /** What the preview showed: a commit, or an upload's hash. */
  readonly revision: string;
  readonly name?: string;
  readonly description?: string;
  readonly userInvocable?: boolean;
  readonly modelInvocable?: boolean;
  /** Install anyway: the person read the findings and installs it all the same. */
  readonly acceptFindings?: boolean;

  constructor(props: CommandProps<InstallBotSkillCommand>) {
    super(props);
    this.scope = props.scope;
    this.botId = props.botId;
    this.source = props.source;
    this.revision = props.revision;
    this.name = props.name;
    this.description = props.description;
    this.userInvocable = props.userInvocable;
    this.modelInvocable = props.modelInvocable;
    this.acceptFindings = props.acceptFindings;
  }
}
