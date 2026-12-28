import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { VoiceSettingsChange } from '@oppenheimer/shared';

export class UpdateVoiceSettingsCommand extends CommandBase {
  readonly organizationId: string;
  readonly change: VoiceSettingsChange;

  constructor(props: CommandProps<UpdateVoiceSettingsCommand>) {
    super(props);
    this.organizationId = props.organizationId;
    this.change = props.change;
  }
}
