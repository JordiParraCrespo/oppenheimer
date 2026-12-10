import type { Locale, TableDensity, Theme } from '@oppenheimer/shared/schemas/profile';

/**
 * A user's own preferences: theme, language, table density, digests.
 *
 * Kernel, not product: every app applies the theme and the language on start,
 * whichever product it is, so it is read through a kernel hook.
 */
export class UserSettingsEntity {
  constructor(
    public readonly userId: string,
    public readonly theme: Theme,
    public readonly locale: Locale,
    public readonly density: TableDensity,
    public readonly weeklyDigest: boolean,
    public readonly productUpdates: boolean,
    /** "Show sessions in the Claude app": the account's hosts start Claude Code with Remote Control. */
    public readonly claudeRemoteControl: boolean,
    /** Seconds without input after which time on a session stops counting as attended. */
    public readonly attentionIdleSeconds: number,
    public readonly createdAt: Date,
    public readonly updatedAt: Date,
  ) {}
}
