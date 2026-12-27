import type { ModelError } from '../models/model.errors.js';
import type {
  AssistantMessage,
  ModelEvent,
  ModelMessage,
  StopReason,
  ToolCallPart,
  ToolResultMessage,
  Usage,
} from '../models/model.types.js';
import type {
  ContinueReason,
  EndReason,
  TurnEvent,
  TurnInput,
  TurnPorts,
  TurnSteer,
  TurnToolResult,
} from './turn.types.js';

/** Where the turn is between two steps. */
export interface TurnState {
  /** Model calls made so far. */
  step: number;
  /** What the turn added to the conversation, in order. */
  added: ModelMessage[];
  usage: Usage;
}

/** What the turn does next, decided from where it is and what just happened. */
export type TurnNext =
  | { do: 'call_model'; reason: ContinueReason | 'start' }
  | { do: 'run_tools'; calls: ToolCallPart[] }
  | { do: 'end'; reason: EndReason; error?: ModelError };

/** What the last step produced, as the decision reads it. */
export type StepOutcome =
  | { after: 'start' }
  | { after: 'model'; reason: StopReason; message: AssistantMessage; error?: ModelError }
  | { after: 'tools'; steered: boolean; stopped: boolean };

/**
 * The turn's one decision, pure: where it goes after each step, with a
 * named reason for every continue and every end. Everything it acts on is
 * in its arguments, so every path is tested without a model.
 */
export function decide(state: TurnState, outcome: StepOutcome, maxSteps?: number): TurnNext {
  const stepsLeft = hasStepsLeft(state, maxSteps);
  switch (outcome.after) {
    case 'start':
      return { do: 'call_model', reason: 'start' };
    case 'model': {
      if (outcome.reason === 'aborted') return { do: 'end', reason: 'stopped' };
      if (outcome.reason === 'error') return { do: 'end', reason: 'failed', error: outcome.error };
      if (outcome.reason === 'refused') return { do: 'end', reason: 'refused' };
      if (outcome.reason === 'max_tokens') return { do: 'end', reason: 'max_tokens' };
      const calls = outcome.message.content.filter(
        (part): part is ToolCallPart => part.type === 'tool_call',
      );
      return calls.length > 0 ? { do: 'run_tools', calls } : { do: 'end', reason: 'answered' };
    }
    case 'tools':
      if (outcome.stopped) return { do: 'end', reason: 'stopped' };
      if (!stepsLeft) return { do: 'end', reason: 'max_steps' };
      return { do: 'call_model', reason: outcome.steered ? 'steered' : 'tool_results' };
  }
}

function hasStepsLeft(state: TurnState, maxSteps?: number): boolean {
  return maxSteps === undefined || state.step < maxSteps;
}

const ZERO: Usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

/**
 * One turn: call the model, run the tools it calls, hand it their results,
 * until it answers or something ends the turn. It holds three promises:
 * every tool call gets exactly one result (a call it does not run is
 * answered saying why), the stream ends with exactly one `end`, last, and
 * never throws, and Stop always ends it.
 *
 * Hooks sit at its safe points: before each model call, before each tool
 * (the tool port decides whether it may run), and after each batch of tools,
 * where what the person sent meanwhile becomes a message of the turn.
 */
export async function* runTurn(
  input: TurnInput,
  ports: TurnPorts,
  signal: AbortSignal,
): AsyncGenerator<TurnEvent> {
  const state: TurnState = { step: 0, added: [], usage: { ...ZERO } };
  const end = (reason: EndReason, error?: ModelError): TurnEvent => ({
    type: 'end',
    reason,
    messages: state.added,
    usage: { ...state.usage },
    ...(error ? { error } : {}),
  });

  let next = decide(state, { after: 'start' }, input.maxSteps);
  try {
    for (;;) {
      if (next.do === 'end') {
        yield end(next.reason, next.error);
        return;
      }
      if (next.do === 'call_model') {
        if (next.reason !== 'start')
          yield { type: 'continue', reason: next.reason, step: state.step };
        const done = yield* callModel(input, ports, state, signal);
        next = decide(state, { after: 'model', ...done }, input.maxSteps);
        continue;
      }
      const stopped = yield* runTools(next.calls, ports, state, signal);
      // With no step left, nothing would read them: they wait for the next turn.
      const steered =
        stopped || !hasStepsLeft(state, input.maxSteps)
          ? false
          : yield* takeSteers(next.calls, ports, state, signal);
      next = decide(
        state,
        { after: 'tools', steered, stopped: stopped || signal.aborted },
        input.maxSteps,
      );
    }
  } catch {
    // The ports promise not to throw; if one does, the turn still ends once.
    yield end(signal.aborted ? 'stopped' : 'failed');
  }
}

/** One model call: its deltas as they come, then its answer added to the turn. */
async function* callModel(
  input: TurnInput,
  ports: TurnPorts,
  state: TurnState,
  signal: AbortSignal,
): AsyncGenerator<
  TurnEvent,
  { reason: StopReason; message: AssistantMessage; error?: ModelError }
> {
  state.step += 1;
  const request = {
    model: input.model,
    system: input.system,
    messages: [...input.messages, ...state.added],
    tools: ports.tools.list.map((tool) => tool.spec),
    ...(input.effort ? { effort: input.effort } : {}),
    ...(input.cacheKey ? { cacheKey: input.cacheKey } : {}),
    ...(input.maxOutputTokens ? { maxOutputTokens: input.maxOutputTokens } : {}),
  };
  let done: Extract<ModelEvent, { type: 'done' }> | null = null;
  for (let attempt = 1; ; attempt += 1) {
    done = null;
    let shown = false;
    for await (const event of ports.model.stream(request, signal)) {
      if (event.type === 'text.delta') {
        shown = true;
        yield { type: 'text.delta', text: event.text };
      } else if (event.type === 'thinking.delta') {
        yield { type: 'thinking.delta', text: event.text };
      } else if (event.type === 'tool_call.start' || event.type === 'tool_call.delta') {
        yield { type: 'writing' };
      } else if (event.type === 'done') done = event;
    }
    // Text the person already read would show twice, so only a failure
    // that showed none is sent again.
    const error = done?.reason === 'error' ? done.error : undefined;
    if (!error || shown || !ports.failover || signal.aborted) break;
    const next = ports.failover.decide(error, attempt, new Date());
    if (next.do === 'give_up') break;
    state.usage = add(state.usage, done?.usage ?? ZERO);
    yield { type: 'retrying', attempt, afterMs: next.afterMs, error };
    if (!(await wait(next.afterMs, signal))) {
      done = {
        type: 'done',
        reason: 'aborted',
        message: { role: 'assistant', content: [] },
        usage: ZERO,
      };
      break;
    }
  }
  const message: AssistantMessage = done?.message ?? { role: 'assistant', content: [] };
  // An answer that ends the turn runs none of its calls, so it keeps none:
  // every call the turn keeps has a result.
  const runsCalls = done?.reason === 'tool_use' || done?.reason === 'end_turn';
  const kept = runsCalls
    ? message
    : { ...message, content: message.content.filter((part) => part.type !== 'tool_call') };
  if (kept.content.length > 0) state.added.push(kept);
  if (done) {
    state.usage = add(state.usage, done.usage);
    yield { type: 'usage', step: done.usage, total: { ...state.usage } };
  }
  for (const part of message.content) {
    if (part.type === 'text' && part.text.trim() !== '')
      yield { type: 'text.done', text: part.text };
  }
  return {
    reason: done?.reason ?? 'error',
    message,
    ...(done?.error ? { error: done.error } : {}),
  };
}

/**
 * Runs one answer's calls: read-only calls next to each other side by side,
 * the rest one at a time, results added in the order of the calls. Says
 * whether Stop came, in which case every call not run is answered as
 * interrupted.
 */
async function* runTools(
  calls: ToolCallPart[],
  ports: TurnPorts,
  state: TurnState,
  signal: AbortSignal,
): AsyncGenerator<TurnEvent, boolean> {
  const readOnly = new Set(
    ports.tools.list.filter((tool) => tool.readOnly).map((tool) => tool.spec.name),
  );
  const results = new Map<string, TurnToolResult>();
  for (const batch of batches(calls, readOnly)) {
    if (signal.aborted) break;
    for (const call of batch) yield { type: 'tool.started', call };
    if (signal.aborted) break;
    const answered = await Promise.all(batch.map((call) => runOne(call, ports, signal)));
    batch.forEach((call, index) => {
      const result = answered[index] as TurnToolResult;
      results.set(call.id, result);
    });
    for (const call of batch) {
      yield { type: 'tool.finished', call, result: results.get(call.id) as TurnToolResult };
    }
  }
  for (const call of calls) {
    if (results.has(call.id)) continue;
    const result = errorResult('Not run: the turn was stopped before this call.');
    results.set(call.id, result);
    yield { type: 'tool.finished', call, result };
  }
  for (const call of calls)
    state.added.push(resultMessage(call, results.get(call.id) as TurnToolResult));
  return signal.aborted;
}

/** Consecutive read-only calls in one batch; every other call a batch of its own. */
function batches(calls: ToolCallPart[], readOnly: ReadonlySet<string>): ToolCallPart[][] {
  const out: ToolCallPart[][] = [];
  for (const call of calls) {
    const last = out.at(-1);
    const parallel = readOnly.has(call.name);
    if (parallel && last?.every((earlier) => readOnly.has(earlier.name))) last.push(call);
    else out.push([call]);
  }
  return out;
}

/** One call's result: refused when the model's input was broken or names no tool, else the tool's own. */
async function runOne(
  call: ToolCallPart,
  ports: TurnPorts,
  signal: AbortSignal,
): Promise<TurnToolResult> {
  if (call.inputError) return errorResult(call.inputError);
  if (!ports.tools.list.some((tool) => tool.spec.name === call.name)) {
    return errorResult(
      `There is no tool named ${call.name}. Call one of the tools you were given.`,
    );
  }
  try {
    return await ports.tools.run(call, signal);
  } catch (error) {
    return errorResult(
      error instanceof Error && error.message ? error.message : 'The tool failed.',
    );
  }
}

/**
 * The safe point after a batch: what the person sent meanwhile becomes
 * messages of the turn, read with the results. A failed ask delivers
 * nothing; the messages wait for the next turn.
 */
async function* takeSteers(
  calls: ToolCallPart[],
  ports: TurnPorts,
  state: TurnState,
  signal: AbortSignal,
): AsyncGenerator<TurnEvent, boolean> {
  if (!ports.steering || signal.aborted) return false;
  let steers: readonly TurnSteer[];
  try {
    steers = await ports.steering.take();
  } catch {
    return false;
  }
  if (steers.length === 0) return false;
  for (const steer of steers)
    state.added.push({ role: 'user', content: [{ type: 'text', text: steer.text }] });
  yield { type: 'steered', steers, afterCallId: (calls.at(-1) as ToolCallPart).id };
  return true;
}

function errorResult(text: string): TurnToolResult {
  return { content: [{ type: 'text', text }], isError: true };
}

function resultMessage(call: ToolCallPart, result: TurnToolResult): ToolResultMessage {
  return {
    role: 'tool',
    callId: call.id,
    name: call.name,
    content: result.content,
    ...(result.isError ? { isError: true } : {}),
  };
}

function add(a: Usage, b: Usage): Usage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
  };
}

/** Waits `ms`, or less when Stop comes; says whether the wait ran out without it. */
function wait(ms: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}
