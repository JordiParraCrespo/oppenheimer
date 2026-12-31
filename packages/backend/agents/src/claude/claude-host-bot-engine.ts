import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import {
  BotEngine,
  type BotEngineEvent,
  type BotHomeTurnFiles,
  type BotHostTurn,
  type BotTurnRequest,
} from '../bot-engine';
import { describeError, failed, guardTurn, ToolCallData } from '../turn';
import { ClaudeEventTranslator } from './claude-events';
import { claudeMessageParts, claudeSubscriptionToken, GLM_BASE_URL } from './claude-options';
import {
  TOOL_NAMES_NOTE,
  type ToolAnswer,
  type ToolListing,
  toolCaller,
  toolListing,
} from './claude-tool-call';

/** What a host is asked to run: one headless Claude Code turn in the bot's folder. */
export interface HostTurnStart {
  hostId: string;
  home: string;
  conversation?: string;
  message: string;
  systemPrompt: string;
  model: string;
  effort?: BotTurnRequest['effort'];
  credential: {
    apiKey: string;
    baseUrl?: string;
    /** Sent as a bearer token (`ANTHROPIC_AUTH_TOKEN`), as GLM's endpoint takes it. */
    bearer: boolean;
    /** A Claude subscription's token (`claude setup-token`), sent as `CLAUDE_CODE_OAUTH_TOKEN`. */
    subscription?: boolean;
  };
  /** The bot's home, when the turn runs in one. */
  files?: BotHomeTurnFiles;
  /** The turn's Oppenheimer tools, served to the host's Claude Code as the `oppenheimer` MCP server. */
  tools?: HostTurnTools;
  /** Run outside the home, with no tools and none of the host's settings: a contact's or a group's turn. */
  guest?: boolean;
}

/**
 * The turn's tools as the host asks for them: the list, and a call run here,
 * in the process that runs the turn, as an in-process turn's tools are.
 */
export interface HostTurnTools {
  list: readonly ToolListing[];
  call(
    name: string,
    input: unknown,
    callId: string | undefined,
    signal: AbortSignal,
  ): Promise<ToolAnswer>;
}

/** What comes back while it runs: Claude Code's stream-json lines, then its end. */
export type HostTurnChunk =
  | { type: 'line'; line: string }
  | { type: 'ended'; exitCode: number | null; stopped: boolean; timedOut: boolean; stderr: string };

/**
 * The host refused the turn before it started, because its exec policy does
 * not give a bot its shell. The message is the host's own words.
 */
export class HostShellBlockedError extends Error {
  override readonly name = 'HostShellBlockedError';
}

/**
 * The way to a bot's home host. `start` yields the run's lines as they come
 * and its end last; aborting `signal` stops the run on the host. It throws
 * when the run cannot start (the host is offline, its exec policy is not
 * `full`, Claude Code is not there), with a message fit to show the person,
 * and throws a `HostShellBlockedError` when the exec policy is why.
 */
export abstract class HostTurnTransport {
  abstract start(start: HostTurnStart, signal: AbortSignal): AsyncIterable<HostTurnChunk>;
}

/**
 * Providers `anthropic` and `glm`, run on the bot's home host: Claude Code,
 * started by the host's runner in the bot's own folder with its shell and
 * files, its stream read back here through the same translator as the
 * in-process engine. The chat's history lives in Claude Code's own
 * conversation there (`--resume`): the first turn on the host carries the
 * earlier turns as a transcript, and later ones only their message.
 */
export class ClaudeHostBotEngine extends BotEngine {
  constructor(private readonly transport: HostTurnTransport) {
    super();
  }

  run(request: BotTurnRequest): AsyncIterable<BotEngineEvent> {
    return guardTurn(request, () => this.stream(request));
  }

  private async *stream(request: BotTurnRequest): AsyncGenerator<BotEngineEvent> {
    const host = request.host;
    if (!host) {
      yield failed('This turn names no host to run on.');
      return;
    }
    if (!host.hostId) {
      yield failed('This bot runs on its home host and has none: choose one in its settings.');
      return;
    }
    if (request.provider !== 'anthropic' && request.provider !== 'glm') {
      yield failed(
        `A ${request.provider} bot cannot run on its host yet: only Anthropic and GLM bots can.`,
      );
      return;
    }
    const made = new ToolCallData();
    const translator = new ClaudeEventTranslator(made);
    const tools: HostTurnTools | undefined =
      request.tools.length > 0
        ? {
            list: toolListing(request.tools),
            call: toolCaller(
              request.tools,
              { signal: request.signal, apiKey: request.apiKey, steering: request.steering },
              made,
            ),
          }
        : undefined;
    let remembered = host.conversation;
    try {
      for await (const chunk of this.transport.start(
        hostTurnStart(request, { ...host, hostId: host.hostId }, tools),
        request.signal,
      )) {
        if (chunk.type === 'ended') {
          const said = chunk.stderr.trim() || undefined;
          if (chunk.timedOut) {
            yield failed('The turn ran past its time on the host and was stopped.');
            return;
          }
          yield* translator.finish(said);
          return;
        }
        const message = parseLine(chunk.line);
        if (!message) continue;
        const conversation = conversationOf(message);
        if (conversation && conversation !== remembered) {
          remembered = conversation;
          await host.remember(conversation);
        }
        yield* translator.translate(message);
      }
      yield* translator.thrown('The host stopped answering before the turn ended.');
    } catch (error) {
      if (request.signal.aborted) throw error;
      if (error instanceof HostShellBlockedError) {
        yield failed(describeError(error), 'host_blocked');
        return;
      }
      yield* translator.thrown(describeError(error));
    }
  }
}

/** The run a host is asked for, from the turn. */
export function hostTurnStart(
  request: BotTurnRequest,
  host: BotHostTurn & { hostId: string },
  tools?: HostTurnTools,
): HostTurnStart {
  const parts = claudeMessageParts(
    host.conversation ? { ...request, history: [] } : request,
  ).filter((part) => part.type === 'text');
  const images = request.images?.length ?? 0;
  const text = parts.map((part) => (part.type === 'text' ? part.text : '')).join('\n\n');
  const glm = request.provider === 'glm';
  return {
    hostId: host.hostId,
    home: host.home,
    ...(host.conversation ? { conversation: host.conversation } : {}),
    message:
      images > 0
        ? `${text}\n\n(${images} attached image${images === 1 ? '' : 's'} could not be passed to this turn.)`
        : text,
    // In its home the manual is `AGENTS.md`, which Claude Code reads itself.
    systemPrompt: host.files ? '' : withToolNames(request.systemPrompt, tools),
    model: request.model,
    ...(request.effort ? { effort: request.effort } : {}),
    credential: {
      apiKey: request.apiKey,
      ...(glm
        ? { baseUrl: request.baseUrl ?? GLM_BASE_URL }
        : request.baseUrl
          ? { baseUrl: request.baseUrl }
          : {}),
      bearer: glm,
      ...(!glm && claudeSubscriptionToken(request.apiKey) ? { subscription: true } : {}),
    },
    ...(host.files
      ? { files: { ...host.files, manual: withToolNames(host.files.manual, tools) } }
      : {}),
    ...(tools ? { tools } : {}),
    ...(host.guest ? { guest: true } : {}),
  };
}

/** The manual, with how Claude Code names our tools when the turn has some. */
function withToolNames(manual: string, tools: HostTurnTools | undefined): string {
  return tools && manual ? `${manual}\n\n${TOOL_NAMES_NOTE}` : manual;
}

function parseLine(line: string): SDKMessage | null {
  try {
    const parsed: unknown = JSON.parse(line);
    return parsed && typeof parsed === 'object' && 'type' in parsed ? (parsed as SDKMessage) : null;
  } catch {
    return null;
  }
}

/** The conversation Claude Code says the run is in: its `init` line names it. */
function conversationOf(message: SDKMessage): string | null {
  if (message.type !== 'system' || (message as { subtype?: string }).subtype !== 'init')
    return null;
  const id = (message as { session_id?: unknown }).session_id;
  return typeof id === 'string' ? id : null;
}
