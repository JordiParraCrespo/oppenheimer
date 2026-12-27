// For the tests of the hooks: what `.claude/settings.json` starts, and for which
// event. A hook that a test hands an event it is never started with looks tested.

import { readFileSync } from 'node:fs';

const SETTINGS = new URL('../../.claude/settings.json', import.meta.url);
const { hooks } = JSON.parse(readFileSync(SETTINGS, 'utf8'));

/** Every hook that the settings start: when, its file, and the seconds that it has. */
export const registered = Object.entries(hooks).flatMap(([event, groups]) =>
  groups.flatMap(({ matcher, hooks: started }) =>
    started.map(({ command, timeout, if: condition }) => {
      const [file = ''] = /\.(agents|claude)\/hooks\/[\w.-]+/.exec(command) ?? [];
      return { event, matcher, condition, file, timeout };
    }),
  ),
);

/** The field of an event that a matcher is about, where that is not the tool. */
const MATCHED = { SessionStart: 'source', InstructionsLoaded: 'load_reason' };

/** Plain names are a list of them, and anything else is an expression. */
function isMatched(matcher, value) {
  if (/^[\w|, -]*$/.test(matcher)) return matcher.split('|').includes(value);
  return new RegExp(matcher).test(value);
}

/** Whether a condition such as `Bash(*.md*)` is about this use of a tool. */
function isAbout(condition, { tool_name, tool_input }) {
  const [, tool, pattern] = /^(\w+)\((.+)\)$/.exec(condition);
  // There a path from the root of the disk begins with two slashes.
  const parts = pattern.replace('//', '/').split(/\*+/);
  const source = parts.map((part) => part.replace(/\W/g, '\\$&')).join('.*');
  const used = tool_input?.command ?? tool_input?.file_path;
  return tool === tool_name && new RegExp(`^${source}$`, 's').test(used);
}

/** The ones among them that Claude Code starts for `event`. */
export function startedFor(event) {
  const name = event.hook_event_name;
  const matched = event[MATCHED[name] ?? 'tool_name'];
  return registered.filter(
    (hook) =>
      hook.event === name &&
      (!hook.matcher || isMatched(hook.matcher, matched)) &&
      (!hook.condition || isAbout(hook.condition, event)),
  );
}
