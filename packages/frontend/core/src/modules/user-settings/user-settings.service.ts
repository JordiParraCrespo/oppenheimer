import { inject, injectable } from 'inversify';
import { TOKENS } from '../../di/tokens';
import type { UserSettingsEntity } from './user-settings.entity';
import type { UserSettingsRepository } from './user-settings.repository';

@injectable()
export class UserSettingsService {
  constructor(
    @inject(TOKENS.UserSettingsRepository)
    private readonly repository: UserSettingsRepository,
  ) {}

  async get(): Promise<UserSettingsEntity> {
    return this.repository.get();
  }

  async setClaudeRemoteControl(enabled: boolean): Promise<UserSettingsEntity> {
    return this.repository.setClaudeRemoteControl(enabled);
  }

  async setAttentionIdle(seconds: number): Promise<UserSettingsEntity> {
    return this.repository.setAttentionIdle(seconds);
  }
}
