import { Injectable } from '@nestjs/common';
import { BotEngine, type BotEngineEvent, type BotTurnRequest } from '@oppenheimer/backend-agents';
import { runBotTurn } from '@oppenheimer/backend-agents/sdk';

/**
 * The API as a host of the bot turn SDK: the turns a workspace runs on
 * Oppenheimer's own loop (`engine: 'own'`). Everything the SDK leaves to its
 * host is decided before the request gets here: the account by
 * `BotTurnKeyFailoverResolver`, the conversation by `BotTurnContextResolver`,
 * the tools with their approvals by `BotToolboxFactory`; and the turn is
 * stored from its events.
 */
@Injectable()
export class OwnLoopBotEngine extends BotEngine {
  run(request: BotTurnRequest): AsyncIterable<BotEngineEvent> {
    const { provider, apiKey, accountId, baseUrl, tools, steering, signal } = request;
    const account = { provider, apiKey, accountId, baseUrl };
    return runBotTurn(request, { account, tools, steering }, signal);
  }
}
