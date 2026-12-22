/**
 * The bot turn SDK (`@oppenheimer/backend-agents/sdk`): one bot turn, run in
 * the host's process on Oppenheimer's own loop. It loads no agent SDK and no
 * NestJS; the package's main entry is where the engines on those are.
 */
export {
  createModelProvider,
  type FailoverDecision,
  type FailoverPolicy,
  type ModelCapabilities,
  ModelError,
  type ModelEvent,
  type ModelProvider,
  type ModelRequest,
  RetryFailoverPolicy,
  type Transport,
  type TransportRequest,
  type TransportResponse,
} from '@oppenheimer/backend-engine';
export type {
  BotEngineEvent,
  BotEngineFailure,
  BotEngineTool,
  BotEngineToolCall,
  BotEngineToolResult,
  BotSteer,
  BotSteering,
} from '../bot-engine';
export type { BotAccount, BotModelPort, BotTurnHost, BotTurnInput } from './bot-turn.types';
export { runBotTurn } from './run-bot-turn';
