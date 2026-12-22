import { BotEngine, type BotEngineEvent, type BotTurnRequest } from '../bot-engine';
import { runBotTurn } from '../sdk/run-bot-turn';

/** The bot turn SDK behind the `BotEngine` port: what `createBotEngine` runs `engine: 'own'` on. */
export class OwnBotEngine extends BotEngine {
  run(request: BotTurnRequest): AsyncIterable<BotEngineEvent> {
    const { tools, steering, signal } = request;
    return runBotTurn(request, { account: request, tools, steering }, signal);
  }
}
