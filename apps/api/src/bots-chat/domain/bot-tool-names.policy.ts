/**
 * The bots' tools as they were named before issue #1352 put every tool under
 * its area (`sessions_start`, `mail_send`) and merged the ones that did one
 * thing two ways. A row stored under an old name (a card still waiting, the
 * owner's setting for a tool, the ledger) keeps working: the migration
 * `RenameBotTools` rewrites what it can, and a call stored with an old name
 * and its old input runs as the tool that does that work now, with the input
 * that tool takes (`currentToolCalls`).
 */

/** Each old name, and the tool that does its work now. */
export const RENAMED_BOT_TOOLS: Readonly<Record<string, string>> = {
  start_session: 'sessions_start',
  start_cloud_session: 'sessions_start',
  start_cloud_sessions: 'sessions_start',
  list_sessions: 'sessions_list',
  search_sessions: 'sessions_list',
  read_session: 'sessions_read',
  read_session_transcript: 'sessions_read',
  send_mail: 'mail_send',
  send_draft: 'mail_send',
  watch_project: 'plan_watch',
  watch_milestone: 'plan_watch',
  unwatch_project: 'plan_unwatch',
  unwatch_milestone: 'plan_unwatch',
};

/** A tool's name as it is now: an old one mapped to its tool, any other as it is. */
export function currentToolName(tool: string): string {
  return Object.hasOwn(RENAMED_BOT_TOOLS, tool) ? (RENAMED_BOT_TOOLS[tool] as string) : tool;
}

/** One stored call: a tool's name and the input it was called with. */
export interface StoredToolCall {
  tool: string;
  input: Record<string, unknown>;
}

type InputAdapter = (input: Record<string, unknown>) => Record<string, unknown>[];

/**
 * How a merged tool's old input reads as its new tool's: the field that now
 * says which of the old tools it was (`where`, `from`, `scope`), and the
 * fields that were renamed. A batch of cloud starts is one start per session.
 * An old name missing here kept its input as it was.
 */
const INPUT_ADAPTERS: Readonly<Record<string, InputAdapter>> = {
  start_session: (input) => [{ ...input, where: 'host' }],
  start_cloud_session: (input) => [{ ...input, where: 'cloud' }],
  start_cloud_sessions: ({ sessions, watch, wait_seconds }) =>
    (Array.isArray(sessions) ? sessions : []).map((each) => ({
      ...(each as Record<string, unknown>),
      where: 'cloud',
      ...(watch === undefined ? {} : { watch }),
      ...(wait_seconds === undefined ? {} : { wait_seconds }),
    })),
  read_session: (input) => [{ ...input, from: 'log' }],
  read_session_transcript: ({ from, ...input }) => [
    { ...input, from: 'transcript', ...(from === undefined ? {} : { position: from }) },
  ],
  watch_project: ({ project_id, ...input }) => [{ ...input, scope: 'project', id: project_id }],
  watch_milestone: ({ milestone_id, ...input }) => [
    { ...input, scope: 'milestone', id: milestone_id },
  ],
  unwatch_project: ({ project_id }) => [{ scope: 'project', id: project_id }],
  unwatch_milestone: ({ milestone_id }) => [{ scope: 'milestone', id: milestone_id }],
};

/**
 * A stored call as today's tools take it: one call for most, one per session
 * for a batch of cloud starts. A call under today's name comes back as it is.
 */
export function currentToolCalls(call: StoredToolCall): StoredToolCall[] {
  const tool = currentToolName(call.tool);
  const adapt = Object.hasOwn(INPUT_ADAPTERS, call.tool) ? INPUT_ADAPTERS[call.tool] : undefined;
  const inputs = adapt ? adapt(call.input) : [call.input];
  return inputs.map((input) => ({ tool, input }));
}
