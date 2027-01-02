import {
  AggregateRoot,
  ArgumentInvalidException,
  type CreateEntityProps,
} from '@oppenheimer/backend-ddd/domain';
import {
  ATTENTION_IDLE_SECONDS,
  DEFAULT_USER_SETTINGS,
  LOCALES,
  type Locale,
  TABLE_DENSITIES,
  type TableDensity,
  THEMES,
  type Theme,
  type UserId,
} from '@oppenheimer/shared';
import { ClaudeRemoteControlChangedDomainEvent } from './events/claude-remote-control-changed.domain-event';

export interface UserSettingsProps {
  theme: Theme;
  locale: Locale;
  density: TableDensity;
  weeklyDigest: boolean;
  productUpdates: boolean;
  /**
   * "Show sessions in the Claude app": the account's hosts start Claude Code
   * with Remote Control. Off until the person turns it on.
   */
  claudeRemoteControl: boolean;
  /** Seconds without input after which the console stops counting attended time. */
  attentionIdleSeconds: number;
}

/** The preferences the settings pane replaces wholesale; the two above have their own routes. */
export type ReplaceableUserSettings = Omit<
  UserSettingsProps,
  'claudeRemoteControl' | 'attentionIdleSeconds'
>;

/**
 * A user's workspace preferences. The aggregate is keyed by the user's own id
 * — there is exactly one settings record per user, so it needs no identity of
 * its own, and a caller can always address it without a lookup.
 *
 * Values are validated here rather than trusted from the row: the columns are
 * plain `varchar` (Postgres enums make every new option a migration), so the
 * aggregate is the only thing standing between a hand-edited row and a client
 * that branches on the value.
 */
export class UserSettingsEntity extends AggregateRoot<UserSettingsProps, UserId> {
  static create(create: CreateEntityProps<UserSettingsProps, UserId>): UserSettingsEntity {
    return new UserSettingsEntity(create);
  }

  /**
   * The preferences a user has before they ever save any. Returned by the read
   * side when no row exists, so an account that has never opened the settings
   * pane answers exactly like one that saved the defaults.
   */
  static createDefault(userId: UserId): UserSettingsEntity {
    return new UserSettingsEntity({
      id: userId,
      props: {
        ...DEFAULT_USER_SETTINGS,
        claudeRemoteControl: false,
        attentionIdleSeconds: ATTENTION_IDLE_SECONDS.default,
      },
    });
  }

  get userId(): UserId {
    return this.id;
  }

  get theme(): Theme {
    return this.props.theme;
  }

  get locale(): Locale {
    return this.props.locale;
  }

  get density(): TableDensity {
    return this.props.density;
  }

  get weeklyDigest(): boolean {
    return this.props.weeklyDigest;
  }

  get productUpdates(): boolean {
    return this.props.productUpdates;
  }

  get claudeRemoteControl(): boolean {
    return this.props.claudeRemoteControl;
  }

  get attentionIdleSeconds(): number {
    return this.props.attentionIdleSeconds;
  }

  /** Leaves "Show sessions in the Claude app" as it is: that switch has its own route. */
  update(props: ReplaceableUserSettings, now: Date): void {
    this.props.theme = props.theme;
    this.props.locale = props.locale;
    this.props.density = props.density;
    this.props.weeklyDigest = props.weeklyDigest;
    this.props.productUpdates = props.productUpdates;
    this.setUpdatedAt(now);
    this.validate();
  }

  /**
   * Turns "Show sessions in the Claude app" on or off. A change is raised for
   * the hosts to follow; saving the value it already has raises nothing.
   */
  setClaudeRemoteControl(enabled: boolean, now: Date): void {
    if (this.props.claudeRemoteControl === enabled) return;
    this.props.claudeRemoteControl = enabled;
    this.setUpdatedAt(now);
    this.addEvent(
      new ClaudeRemoteControlChangedDomainEvent({
        aggregateId: this.id,
        enabled,
        reason: enabled
          ? 'The account turned on Show sessions in the Claude app'
          : 'The account turned off Show sessions in the Claude app',
      }),
    );
  }

  /** Sets the attended-time idle threshold, in seconds. */
  setAttentionIdleSeconds(seconds: number, now: Date): void {
    if (this.props.attentionIdleSeconds === seconds) return;
    this.props.attentionIdleSeconds = seconds;
    this.setUpdatedAt(now);
    this.validate();
  }

  public validate(): void {
    if (!THEMES.includes(this.props.theme)) {
      throw new ArgumentInvalidException(`Unknown theme: ${this.props.theme}`);
    }
    if (!LOCALES.includes(this.props.locale)) {
      throw new ArgumentInvalidException(`Unknown locale: ${this.props.locale}`);
    }
    if (!TABLE_DENSITIES.includes(this.props.density)) {
      throw new ArgumentInvalidException(`Unknown table density: ${this.props.density}`);
    }
    const idle = this.props.attentionIdleSeconds;
    if (
      !Number.isInteger(idle) ||
      idle < ATTENTION_IDLE_SECONDS.min ||
      idle > ATTENTION_IDLE_SECONDS.max
    ) {
      throw new ArgumentInvalidException(`Idle threshold out of range: ${idle}`);
    }
  }
}
