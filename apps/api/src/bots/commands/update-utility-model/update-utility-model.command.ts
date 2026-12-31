import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UtilityModelSettings } from '@oppenheimer/shared';

export class UpdateUtilityModelCommand extends CommandBase {
  readonly organizationId: OrganizationId;
  readonly settings: UtilityModelSettings;

  constructor(props: CommandProps<UpdateUtilityModelCommand>) {
    super(props);
    this.organizationId = props.organizationId;
    this.settings = props.settings;
  }
}
