import { QueryBase } from '@oppenheimer/backend-ddd';

/** The bundle kept of a bot's home, asked by the host it is to run on. */
export class FindBotHomeQuery extends QueryBase {
  readonly hostId: string;
  readonly botId: string;

  constructor(props: { hostId: string; botId: string }) {
    super();
    this.hostId = props.hostId;
    this.botId = props.botId;
  }
}
