import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';

export class FindBotSkillFileQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly botId: string;
  readonly skillId: string;
  readonly path: string;

  constructor(props: { scope: AccessScope; botId: string; skillId: string; path: string }) {
    super();
    this.scope = props.scope;
    this.botId = props.botId;
    this.skillId = props.skillId;
    this.path = props.path;
  }
}
