import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { SkillInstallSource } from '../../application/skill-install.resolver';

export class PreviewBotSkillInstallQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly botId: string;
  readonly source: SkillInstallSource;

  constructor(props: { scope: AccessScope; botId: string; source: SkillInstallSource }) {
    super();
    this.scope = props.scope;
    this.botId = props.botId;
    this.source = props.source;
  }
}
