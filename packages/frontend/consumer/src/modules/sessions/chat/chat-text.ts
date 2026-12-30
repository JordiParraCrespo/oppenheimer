import { CODING_AGENTS, MODEL_EFFORT_SUFFIX } from '@oppenheimer/shared/agents';
import type { ChatCommandTail } from './agent-activity';
import type { ChatToolCall } from './session-chat-types';

/**
 * What a command was for, in the agent's own words ("Measuring gas vs
 * execution time across iteration counts"), as its terminal names the call;
 * none for any other kind of call, or a command that did not say.
 */
export function commandPurposeOf(call: ChatToolCall): string | null {
  return call.kind === 'command' && call.description ? call.description : null;
}

/**
 * A plan's own heading, which titles its card, and the plan under it. A
 * heading that only says "Plan" repeats the card's badge, so it is dropped.
 */
export function planParts(plan: string): { title: string | null; body: string } {
  const [, heading, body] = /^\s*#{1,3}[ \t]+(\S.*)\n([\s\S]*)$/.exec(plan) ?? [];
  if (heading === undefined || body === undefined) return { title: null, body: plan };
  const title = heading.trim();
  return { title: /^(the )?plan$/i.test(title) ? null : title, body: body.trim() };
}

/** A path as the eye reads it: the file's name first, its folder after it. */
export function pathParts(path: string): { name: string; folder: string } {
  const trimmed = path.replace(/\/+$/, '');
  const slash = trimmed.lastIndexOf('/');
  return slash < 0
    ? { name: trimmed, folder: '' }
    : { name: trimmed.slice(slash + 1), folder: trimmed.slice(0, slash) };
}

/** The first line of a failure, shown under its call without opening it. */
export function firstLine(text: string | null): string | null {
  const line = text
    ?.split('\n')
    .map((part) => part.trim())
    .find(Boolean);
  return line ?? null;
}

/** A command without its spaces: a screen that wraps one breaks a long path too, where it had none. */
const squash = (text: string) => text.replace(/\s+/g, '');

/**
 * What a running command printed, off the agent's screen, if it is this
 * command's: the screen names the call it draws (cut short, or with a
 * prefix the agent drops), so the call's command has to hold what the
 * screen shows of it. None when it is another command's, or there is none.
 */
export function tailLinesOf(
  tail: ChatCommandTail | undefined,
  command: string | null,
): readonly string[] | null {
  if (!tail) return null;
  if (tail.command && !squash(command ?? '').includes(squash(tail.command))) return null;
  return tail.lines;
}

/**
 * The agent catalog's models by id, as people say them ("GPT-6.1 Sol"):
 * each id as the CLI takes it, and without the provider OpenCode puts in
 * front of it (`anthropic/`), which is how OpenCode names the model that
 * answered.
 */
const MODEL_LABELS: ReadonlyMap<string, string> = new Map([
  ...Object.values(CODING_AGENTS).flatMap((agent) =>
    agent.models.flatMap((model): [string, string][] => [
      [model.id, model.label],
      [model.id.slice(model.id.indexOf('/') + 1), model.label],
    ]),
  ),
  // Additional models agy 1.6.5 serves (`agy models`) beyond the picker catalog.
  ['gemini-helium', 'Gemini Helium'],
  ['gemini-pro-orchestrator-neon', 'Orchestrator (Neon)'],
  ['gemini-pro-orchestrator', 'Orchestrator (Carbon)'],
]);

/**
 * A model id as people say it: the catalog's name for it ("GPT-6.1 Sol"),
 * else a Claude id read as one (`claude-opus-5-5` reads "Opus 5.5"). Any
 * other is shown as it came.
 */
export function modelName(model: string | null): string | null {
  if (!model) return null;
  const known = MODEL_LABELS.get(model) ?? MODEL_LABELS.get(model.replace(MODEL_EFFORT_SUFFIX, ''));
  if (known) return known;
  const match = /^claude-([a-z]+)-(\d+)(?:-(\d+))?/.exec(model);
  if (!match) return model;
  const [, family = '', major, minor] = match;
  return `${family.charAt(0).toUpperCase()}${family.slice(1)} ${major}${minor ? `.${minor}` : ''}`;
}
