/**
 * For an engine of your own (one on a vendor's agent SDK, say) that keeps the
 * turn's contract: `guardTurn` holds its stream to one `done`, last, with no
 * throw and no key, and `runTool` runs a tool with the key redacted and the
 * loop guard asked. A host that only runs turns needs none of it.
 */
export { LOOP_GUARD_DATA_KEY, ToolLoopGuard } from './bot/tool-loop-guard.js';
export { failureOfKind } from './bot/turn-failure.js';
export {
  BOT_ENGINE_WORKING_EVERY_MS,
  describeError,
  failed,
  failureOf,
  guardTurn,
  type MessagePart,
  messageParts,
  runTool,
  type TurnSecrets,
  toAsync,
} from './bot/turn-guard.js';
export { namedKindOf } from './models/openai-errors.js';
