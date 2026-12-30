// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readAgentAsking } from '@oppenheimer/frontend-consumer';
import type { ChatAgentId } from '@oppenheimer/shared/agents';
import { describe, expect, it } from 'vitest';

/** The screens the runner's detection is held to: the real CLIs', captured, `blocked-*` those that wait on an answer. */
const AGENTS = resolve(import.meta.dirname, '../../../../runner/internal/sessions/adapters/agents');
const FOLDERS: [ChatAgentId, string][] = [
  ['claude-code', 'claude'],
  ['codex', 'codex'],
  ['opencode', 'opencode'],
  ['antigravity', 'antigravity'],
  ['grok', 'grok'],
  ['qwen', 'qwen'],
];
/**
 * A subagent waits on these, and the prompt under it still takes a message: the
 * keys that answer it are none a message types.
 */
const TAKES_MESSAGE = new Set([
  'antigravity/blocked-subagent.txt',
  'antigravity/blocked-subagent-main-working-narrow.txt',
]);
const SCREENS = FOLDERS.flatMap(([agent, folder]) => {
  const at = resolve(AGENTS, folder, 'testdata/screens');
  return readdirSync(at)
    .filter((name) => name.endsWith('.txt'))
    .map((name) => ({
      agent,
      name: `${folder}/${name}`,
      blocked: name.startsWith('blocked') && !TAKES_MESSAGE.has(`${folder}/${name}`),
      rows: readFileSync(resolve(at, name), 'utf8').split('\n'),
    }));
});

describe('readAgentAsking on the screens the runner knows', () => {
  // What breaks this: a pattern that misses one of an agent's questions, so a
  // message goes to it and its Enter approves what the cursor is on.
  it.each(SCREENS.filter(({ blocked }) => blocked))('holds a message at $name', (screen) => {
    expect(readAgentAsking(screen.rows, screen.agent)).not.toBeNull();
    // A guest's share does not say whose screen it is.
    expect(readAgentAsking(screen.rows)).not.toBeNull();
  });

  // What breaks this: a pattern an agent at work or at its prompt draws too,
  // so nothing the person writes is ever sent.
  it.each(SCREENS.filter(({ blocked }) => !blocked))('lets one go at $name', (screen) => {
    expect(readAgentAsking(screen.rows, screen.agent)).toBeNull();
    expect(readAgentAsking(screen.rows)).toBeNull();
  });
});
