import type { SessionSearchMatch } from '../../../../../sessions/database/work-session.repository.port';
import { SESSION_NAME_HIT } from '../../../../../sessions/domain/session-search.policy';
import { searchWords, snippetAround } from '../../../../domain/messages/bot-chat-search.policy';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';
import { fenceUntrusted, formatToolTime } from '../../../../domain/tools/bot-tool-text.policy';
import { SESSION_GROUP_PHRASES } from '../../domain/sessions/bot-session-group.policy';

/**
 * How `sessions_list` says what it found: each session
 * that matched, best first, with what the console files it under and the
 * entries that matched, each a short window around the words, all fenced as
 * the sessions' data. Pure; the search is the sessions module's
 * `SearchSessionsQuery`.
 */

/** A name by id, as the owner can read it; absent when they cannot. */
type Names = ReadonlyMap<string, string>;

/** What each kind of matching entry was, in the words `sessions_read` uses. */
const HIT_LABELS: Readonly<Record<string, string>> = {
  [SESSION_NAME_HIT]: 'its name',
  'prompt.first': 'first task',
  'prompt.sent': 'follow-up prompt',
  'turn.requested': 'follow-up requested',
  'turn.ended': "the agent's result",
  'session.failed': 'failure',
  'session.named': 'named',
  'agent.notified': "the agent's note",
  'wake.requested': "the agent's wake-up note",
  'file.shared': 'shared file',
  'agent.observed': "the agent's status",
  'agent.decision': 'question or permission asked',
};

export interface SessionSearchAnswer {
  query: string;
  matches: readonly SessionSearchMatch[];
  projects: Names;
  hosts: Names;
  timeZone: string;
  now: Date;
}

/** The tool's answer: the hits in words, or how to search again when there are none. */
export function describeSessionSearch(answer: SessionSearchAnswer): string {
  const { query, matches } = answer;
  if (matches.length === 0) {
    return promptText('sessions/tools.search-none', { query });
  }
  const words = searchWords(query);
  const lines = matches.flatMap((match) => [
    sessionLine(match, answer),
    ...match.hits.map(
      (hit) =>
        `  - ${formatToolTime(hit.at, answer.timeZone)}, ${HIT_LABELS[hit.kind] ?? hit.kind}: ${snippetAround(hit.text, words)}`,
    ),
  ]);
  return [
    promptText('sessions/tools.search-header', {
      query,
      matchesCount: String(matches.length),
    }),
    fenceUntrusted('session_search', lines.join('\n')),
    promptText('sessions/tools.describe-session-search-read-one-read'),
  ].join('\n');
}

function sessionLine(match: SessionSearchMatch, answer: SessionSearchAnswer): string {
  const { session } = match;
  const group = session.group(answer.now);
  const where = session.hostId
    ? `host ${labelOf(session.hostId, answer.hosts)}`
    : "in its vendor's cloud";
  return `- ${session.id} "${session.name}" [${group} (${SESSION_GROUP_PHRASES[group]}); ${session.state}; project ${labelOf(session.projectId, answer.projects)}; ${where}]`;
}

/** `"Website" (id)`, or the bare id when the owner cannot read it. */
function labelOf(id: string, names: Names): string {
  const name = names.get(id);
  return name ? `"${name}" (${id})` : id;
}
