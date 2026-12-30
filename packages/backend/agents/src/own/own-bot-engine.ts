import { runBotTurn } from '@oppenheimer/agents-sdk';
import { BotEngine, type BotEngineEvent, type BotTurnRequest } from '../bot-engine';

/** The bot turn SDK behind the `BotEngine` port: what `createBotEngine` runs `engine: 'own'` on. */
export class OwnBotEngine extends BotEngine {
  run(request: BotTurnRequest): AsyncIterable<BotEngineEvent> {
    const { tools, steering, signal } = request;
    return runBotTurn(request, { account: request, tools, steering }, signal);
  }
}
