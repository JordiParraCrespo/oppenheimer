import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';

/** One skill of a bot by its id, with where it was installed from when it was. */
export class FindInstalledBotSkillQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly botId: string;
  readonly skillId: string;

  constructor(props: { scope: AccessScope; botId: string; skillId: string }) {
    super();
    this.scope = props.scope;
    this.botId = props.botId;
    this.skillId = props.skillId;
  }
}
