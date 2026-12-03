import { ContainerModule } from 'inversify';
import { TOKENS } from '../../di/tokens';
import { BotGroupChatsRepository } from './bot-group-chats.repository';
import { BotsRepository } from './bots.repository';

export const BotsModule = new ContainerModule(({ bind }) => {
  bind(TOKENS.BotsRepository).to(BotsRepository).inSingletonScope();
  bind(TOKENS.BotGroupChatsRepository).to(BotGroupChatsRepository).inSingletonScope();
});
