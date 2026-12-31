import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';

/** Stages again the deliveries whose job never processed them; the five-minute sweep raises it. */
export class RestageUnprocessedDeliveriesCommand extends CommandBase {
  readonly now: Date;

  constructor(props: CommandProps<RestageUnprocessedDeliveriesCommand>) {
    super(props);
    this.now = props.now;
  }
}
