import { skillsInUse } from '@oppenheimer/frontend-consumer';
import { leadThenFollow, type SlashCommand } from '@oppenheimer/frontend-web';
import {
  BOT_BUILT_IN_COMMANDS,
  BOT_RUNNABLE_BUILT_IN_SKILL_NAMES,
  BOT_SKILL_NAME_PATTERN,
} from '@oppenheimer/shared/schemas/bot-skill';

/**
 * What the person is typing after `/`, while the draft is only a command
 * being written (`/rel`, or `/` alone); null once it has a space, a second
 * line or anything before the slash, when the menu has nothing to offer.
 */
export function slashQuery(draft: string): string | null {
  const match = /^\/([a-z0-9-]*)$/.exec(draft);
  return match ? (match[1] ?? '') : null;
}

/**
 * The names a command runs something else under; a skill under a built-in
 * skill's name (`oppenheimer`) is still the bot's and still runs.
 */
const RESERVED: readonly string[] = ['skill', ...BOT_BUILT_IN_COMMANDS];

/**
 * The menu's rows: the built-ins that match first, then the skills, within
 * the menu's cap. A skill saved under a name that is now a built-in's is
 * left out, since its `/<name>` runs the built-in.
 */
export function slashMenuItems(
  builtIns: readonly SlashCommand[],
  skills: readonly SlashCommand[],
  query: string,
): { builtIns: SlashCommand[]; skills: SlashCommand[] } {
  const [ownBuiltIns, ownSkills] = leadThenFollow(
    builtIns,
    skills.filter((skill) => !RESERVED.includes(skill.name)),
    query,
  );
  return { builtIns: ownBuiltIns, skills: ownSkills };
}

/** What each built-in says in the menu, by its translation key. */
const BUILT_IN_DESCRIPTIONS = {
  goal: 'bots.chat.slash.builtIn.goal',
  usage: 'bots.chat.slash.builtIn.usage',
  loop: 'bots.chat.slash.builtIn.loop',
  schedule: 'bots.chat.slash.builtIn.schedule',
  recap: 'bots.chat.slash.builtInSkill.recap',
} as const satisfies Record<
  (typeof BOT_BUILT_IN_COMMANDS)[number] | (typeof BOT_RUNNABLE_BUILT_IN_SKILL_NAMES)[number],
  string
>;

/** A translation key a built-in's row reads its description from. */
type SlashDescriptionKey = (typeof BUILT_IN_DESCRIPTIONS)[keyof typeof BUILT_IN_DESCRIPTIONS];

/** A skill of the bot's own, as the menu reads it. */
type OwnSkill = SlashCommand & { userInvocable: boolean; archived?: boolean };

/**
 * What each `/<name>` runs for a bot, uncapped and in the menu's order, the
 * one place that decides it: the built-in commands, always; then the built-in
 * skills the person may run (`/recap`), then the bot's own that they may run.
 * A skill of the bot's saved under a built-in skill's name before it was
 * reserved is the one `/<name>` means, so the built-in gives way to it, even
 * when only the bot may use it and neither is offered. An archived skill is
 * not offered and shadows nothing. Until the bot's
 * skills are read (`undefined`: loading, or the read failed) that cannot be
 * told, so no skill is offered yet.
 */
function runnableCommands(
  own: readonly OwnSkill[] | undefined,
  describe: (key: SlashDescriptionKey) => string,
): { builtIns: SlashCommand[]; skills: SlashCommand[] } {
  const row = (kind: string, name: keyof typeof BUILT_IN_DESCRIPTIONS): SlashCommand => ({
    id: `${kind}:${name}`,
    name,
    command: `/${name}`,
    description: describe(BUILT_IN_DESCRIPTIONS[name]),
  });
  const builtIns = BOT_BUILT_IN_COMMANDS.map((name) => row('built-in', name));
  if (!own) return { builtIns, skills: [] };
  // An archived skill runs nothing, and the API no longer reads its name as the bot's.
  const inUse = skillsInUse(own);
  const shadowed = new Set(inUse.map((skill) => skill.name));
  const skills = [
    ...BOT_RUNNABLE_BUILT_IN_SKILL_NAMES.filter((name) => !shadowed.has(name)).map((name) =>
      row('built-in-skill', name),
    ),
    ...inUse.filter((skill) => skill.userInvocable),
  ];
  return { builtIns, skills };
}

/** The `/` menu's rows for a bot: what `runnableCommands` offers that matches, within the cap. */
export function slashMenuRows(
  query: string,
  own: readonly OwnSkill[] | undefined,
  describe: (key: SlashDescriptionKey) => string,
): { builtIns: SlashCommand[]; skills: SlashCommand[] } {
  const { builtIns, skills } = runnableCommands(own, describe);
  return slashMenuItems(builtIns, skills, query);
}

/** The draft once a command is picked: the command and a space for its input. */
export function pickedDraft(command: Pick<SlashCommand, 'name'>): string {
  return `/${command.name} `;
}

/** A skill's name, as the schema owns it, after a slash and before a space or the end. */
const LEADING_COMMAND = new RegExp(
  `^/${BOT_SKILL_NAME_PATTERN.source.replace(/^\^|\$$/g, '')}(?=\\s|$)`,
);

/**
 * The `/command` a message starts with (`/ship` in `/ship fix the build`),
 * marked in the composer and in the sent bubble; null when it does not start
 * with one. Any name a skill could take counts, whether or not the bot has it.
 */
export function leadingCommand(text: string): string | null {
  return LEADING_COMMAND.exec(text)?.[0] ?? null;
}

/**
 * What a sent `/command` does, as the `/` menu says it: the description of
 * what `runnableCommands` says the name runs, with its order and shadowing;
 * undefined when it runs nothing the person may run, or names a skill while
 * the bot's skills are unread.
 */
export function commandDescription(
  command: string,
  own: readonly OwnSkill[] | undefined,
  describe: (key: SlashDescriptionKey) => string,
): string | undefined {
  const { builtIns, skills } = runnableCommands(own, describe);
  const runs = [...builtIns, ...skills.filter((skill) => !RESERVED.includes(skill.name))].find(
    (candidate) => candidate.command === command,
  );
  return runs?.description || undefined;
}
