import {
  cutRuns,
  type ExploredPart,
  type ExploreTarget,
  type ExploreVerb,
  exploredParts,
} from '../../chat/chat-runs';
import { classifyTool } from '../../chat/chat-tools';
import type { BotToolStep } from '../bot-conversation.entity';

/**
 * Which of a bot's calls only look around, for the chats' shared fold
 * (`cutRuns`, `exploredParts`), and the runs its trace draws. A bot has no
 * file tools, so its read-only calls are known by name: a tool whose verb
 * reads (`read`, `get`, `list`, `search`), first as the tools were named
 * before #1352 (`read_session`) or after its area as they are now
 * (`sessions_read`, `mail_search`); the few that only look (`peek`,
 * `recall`, `run_history`); and a web call, which the shared `classifyTool`
 * knows (a search, or a fetch that opens a page). Any other call ends the run.
 */

/** How an MCP tool's name reaches the chat: `mcp__<server>__<tool>`. */
const MCP_PREFIX = /^mcp__[^_]+(?:_[^_]+)*__/;

const VERBS: Record<string, ExploreVerb> = {
  read: 'read',
  get: 'read',
  list: 'list',
  search: 'search',
};

/**
 * What a tool named for its verb looks at: the verb first (`list_sessions`,
 * the names before #1352) or second, after the tool's area (`sessions_list`,
 * `mail_read_thread`), with the rest as what it reads. A list given a query
 * searches.
 */
function verbOf(
  key: string,
  input: Record<string, unknown>,
): { verb: ExploreVerb; object: string } | null {
  const [first = '', second = '', ...rest] = key.split('_');
  const leading = VERBS[first];
  const trailing = second ? VERBS[second] : undefined;
  const verb = leading ?? trailing;
  if (!verb) return null;
  const object = leading ? [second, ...rest].filter(Boolean).join('_') : [first, ...rest].join('_');
  const searches = verb === 'list' && queryOf(input) !== undefined;
  return { verb: searches ? 'search' : verb, object };
}

/**
 * Read-only tools of ours whose name says no verb, named by their name; our
 * `web_fetch`, which `classifyTool` does not take for a web call, by its site.
 */
const NAMED: Record<string, ExploreVerb> = {
  web_fetch: 'read',
  peek: 'read',
  recall: 'search',
  run_history: 'read',
};

const QUERY_MAX = 40;

function queryOf(input: Record<string, unknown>): string | undefined {
  const value = input.query ?? input.q ?? input.pattern;
  if (typeof value !== 'string' || value.trim() === '') return undefined;
  const line = value.trim().split('\n')[0] ?? '';
  return line.length > QUERY_MAX ? `${line.slice(0, QUERY_MAX)}…` : line;
}

/** The site a fetch read, or its address as it came. */
function siteOf(input: Record<string, unknown>): string {
  const url = typeof input.url === 'string' ? input.url : '';
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

/** The verb of a call that only looks around, and the part of its name or the site it looked at. */
function lookOf(
  step: Pick<BotToolStep, 'name' | 'input'>,
): { verb: ExploreVerb; object: string } | null {
  const web = classifyTool(step.name, step.input, 'bot');
  if (web.kind === 'web') {
    return web.opensPage
      ? { verb: 'read', object: siteOf(step.input) }
      : { verb: 'search', object: '' };
  }
  const key = step.name.replace(MCP_PREFIX, '').toLowerCase();
  const named = NAMED[key];
  if (named) return { verb: named, object: key === 'web_fetch' ? siteOf(step.input) : key };
  return verbOf(key, step.input);
}

/**
 * What a read-only call looked at, named by what it read in words off the
 * tool's name ("session", "mail thread"), a site for a fetch, and what a
 * search searched for (mail “invoice”); none for a call that may change
 * something. Two reads of one kind of thing are one name.
 */
export function stepExplore(step: Pick<BotToolStep, 'name' | 'input'>): ExploreTarget | null {
  const base = lookOf(step);
  if (!base) return null;
  const query = base.verb === 'search' ? queryOf(step.input) : undefined;
  const label = [base.object.replaceAll('_', ' '), query ? `“${query}”` : '']
    .filter(Boolean)
    .join(' ');
  return { verb: base.verb, key: label, label };
}

/**
 * Whether a call only looks around (`stepExplore` names what it read). The
 * one definition for what folds into an "Explored" run and what the live
 * line's orb searches for, so the two never drift apart.
 */
export function looksAround(step: Pick<BotToolStep, 'name' | 'input'>): boolean {
  return stepExplore(step) !== null;
}

/**
 * A run of the bot's finished calls as its trace draws it: a stretch that
 * only looked around, with what it looked at and whether the call in flight
 * is one more read (`exploring`), or a stretch of the rest.
 */
export type TraceRun =
  | {
      kind: 'explored';
      key: string;
      steps: BotToolStep[];
      parts: ExploredPart[];
      exploring: boolean;
    }
  | { kind: 'tools'; key: string; steps: BotToolStep[] };

/**
 * The bot's calls as the runs its trace draws, each holding only the calls
 * that finished: a call still running is the turn's live line, not a trace
 * line, but while the turn is `live` a running read keeps its run Exploring.
 * A run with nothing finished yet is not drawn.
 */
export function traceRuns(steps: readonly BotToolStep[], live: boolean): TraceRun[] {
  return cutRuns(steps, looksAround).flatMap((run): TraceRun[] => {
    const done = run.items.filter((step) => step.output !== null);
    const [first] = done;
    if (!first) return [];
    if (!run.explored) return [{ kind: 'tools', key: first.callId, steps: done }];
    return [
      {
        kind: 'explored',
        key: first.callId,
        steps: done,
        parts: exploredParts(done, (step) => {
          const target = stepExplore(step);
          return target ? [target] : null;
        }),
        exploring: live && done.length < run.items.length,
      },
    ];
  });
}
