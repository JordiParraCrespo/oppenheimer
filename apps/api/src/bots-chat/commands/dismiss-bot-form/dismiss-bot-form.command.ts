import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId, Scope } from '@oppenheimer/shared';

export class DismissBotFormCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly botId: BotId;
  readonly formId: string;
  /** What the person added: why not, or what to do instead. */
  readonly note: string | null;
  /** Who dismissed, as the bot is told: the caller's name. */
  readonly deciderName: string;
  /** The dismissing credential's scopes; null for a browser session. */
  readonly credentialScopes: readonly Scope[] | null;

  constructor(props: CommandProps<DismissBotFormCommand>) {
    super(props);
    this.scope = props.scope;
    this.botId = props.botId;
    this.formId = props.formId;
    this.note = props.note ?? null;
    this.deciderName = props.deciderName;
    this.credentialScopes = props.credentialScopes ?? null;
  }
}
