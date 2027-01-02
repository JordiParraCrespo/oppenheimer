import type { RepositoryPort } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';
import type { UserSettingsEntity } from '../domain/user-settings.entity';

/**
 * No `save`: three commands write this one row, so a copy loaded earlier may
 * not be written back over it. An edit is `edit`.
 */
export interface UserSettingsRepositoryPort
  extends Omit<RepositoryPort<UserSettingsEntity>, 'save'> {
  /**
   * Applies `change` to the settings as they are now, starting from the
   * defaults when the account has none, and holds the row until the result and
   * the events it raised are committed. Two edits at once are made one after
   * the other, a first save included; when `change` throws, nothing is written
   * and no row is made.
   */
  edit(userId: UserId, change: (settings: UserSettingsEntity) => void): Promise<UserSettingsEntity>;
}
