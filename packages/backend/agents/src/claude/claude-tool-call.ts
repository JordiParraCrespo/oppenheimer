import type { BotEngineTool, BotSteering } from '../bot-engine';
import { deliverSteers, runTool, type ToolCallData } from '../turn';

// What Claude Code needs of the turn's tools, wherever it runs: their names,
// their listing and a call. The MCP transport is `claude-tool-server.ts`
// here, and the runner's `runner mcp --bot` on a bot's host.

/** The MCP server name; Claude Code calls our tools `mcp__oppenheimer__<name>`. */
export const TOOL_SERVER_NAME = 'oppenheimer';

const TOOL_PREFIX = `mcp__${TOOL_SERVER_NAME}__`;

export function qualifiedToolName(name: string): string {
  return `${TOOL_PREFIX}${name}`;
}

/**
 * What a bot is told about calling its tools on this engine, after its own
 * system prompt. Everything a model reads names our tools bare
 * (`send_to_session`): the prompt, the turn's message and wakes, the tools'
 * descriptions and answers. Claude Code serves them only as
 * `mcp__oppenheimer__<name>`, and a call by the bare name is answered "No
 * such tool" without the tool running (2026-11-24: about half of a bot eval's
 * runs). Said once rather than rewritten into those texts, which carry the
 * person's words and the world's (`react`, `remember`, a path), and fixed for
 * every turn, so the prompt cache holds.
 */
export const TOOL_NAMES_NOTE = [
  'How to call your tools here: each one is served as',
  `${TOOL_PREFIX}<name>. Wherever a tool is named by its plain name (in these instructions,`,
  "a message, a tool's description or a tool's answer), call it with that prefix: send_to_session",
  `is ${qualifiedToolName('send_to_session')}. A call by the plain name runs nothing.`,
  'To the person, name tools plainly, without the prefix.',
].join(' ');

/** Our name for a tool Claude Code reports: the MCP prefix stripped, built-ins as they are. */
export function botToolName(name: string): string {
  return name.startsWith(TOOL_PREFIX) ? name.slice(TOOL_PREFIX.length) : name;
}

/** What a turn's tools run with, wherever they are served from. */
export interface ToolTurn {
  signal: AbortSignal;
  apiKey: string;
  steering?: BotSteering;
}

/** One tool as an MCP server lists it. */
export interface ToolListing {
  name: string;
  description: string;
  /** JSON Schema of an object. */
  inputSchema: { type: 'object' } & Record<string, unknown>;
  readOnly: boolean;
  /** Never left behind the tool search. */
  alwaysLoad: boolean;
}

/** What a call answered, as the model reads it. */
export interface ToolAnswer {
  text: string;
  isError: boolean;
  images: readonly { data: string; mimeType: string }[];
  /**
   * The messages the person sent meanwhile, for after the text: kept apart
   * so a path that has to cut the text never cuts them, since they are
   * already taken from the queue and the call reports them delivered.
   */
  steered: string;
}

/**
 * The turn's tools as an MCP server lists them: their JSON Schemas as they
 * are, rather than through zod shapes the SDK would turn back into JSON
 * Schema.
 */
export function toolListing(tools: readonly BotEngineTool[]): ToolListing[] {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: { type: 'object' as const, ...tool.inputSchema },
    readOnly: tool.readOnly === true,
    alwaysLoad: !tool.deferrable,
  }));
}

/**
 * Runs one call of the turn's tools, whether Claude Code runs here or on the
 * bot's host. What the call made goes into `made` under the tool use Claude
 * Code names, for the translator to put on that call's `tool.finished`, and
 * so do the messages the person sent meanwhile, which ride the call's result
 * (`deliverSteers`).
 */
export function toolCaller(
  tools: readonly BotEngineTool[],
  turn: ToolTurn,
  made: ToolCallData,
): (name: string, input: unknown, callId: unknown, signal: AbortSignal) => Promise<ToolAnswer> {
  const byName = new Map(tools.map((tool) => [tool.name, tool]));
  return async (name, input, callId, signal) => {
    const tool = byName.get(name);
    if (!tool) return { text: `Unknown tool: ${name}`, isError: true, images: [], steered: '' };
    // The call's own end counts too: a call cancelled because the host went
    // away takes no message from the queue that nothing would deliver.
    const callSignal = AbortSignal.any([turn.signal, signal]);
    const result = await runTool(tool, input ?? {}, {
      signal: callSignal,
      apiKey: turn.apiKey,
      guard: made.loops,
      ...(typeof callId === 'string' ? { callId } : {}),
    });
    made.record(callId, result.data);
    const steered = await deliverSteers(
      '',
      { steering: turn.steering, signal: callSignal, callId },
      made,
    );
    return {
      text: result.content,
      steered,
      isError: result.isError,
      images: (result.images ?? []).map((image) => ({
        data: image.data,
        mimeType: image.mimeType,
      })),
    };
  };
}
