import type { BotComputerEntryResponse } from '@oppenheimer/shared/schemas/bot-computer';

/** What the Computer tab opens: a file of the home, or a job's log. */
export type BotComputerTarget = { kind: 'file'; path: string } | { kind: 'job'; jobId: string };

/** One top folder of a home and the files under it, or the home's own files (`name` empty). */
export interface BotComputerFolder {
  name: string;
  files: BotComputerEntryResponse[];
}

/**
 * The home's top folders in the order its layout gives them (what the bot is
 * told it keeps where), then any other folder by name. The home's own files
 * (`SOUL.md`, `INSTRUCTIONS.md`…) come first.
 */
const LAYOUT = ['projects', 'bin', 'skills', 'state', 'files', 'memory', 'journal', 'inbox'];

/**
 * A listing grouped by top folder, folders' own entries left out (a folder
 * shows by its files). A top folder with no file in it yet is left out: a
 * new home has eight, and a card each saying so buried the files it has.
 */
export function botComputerFolders(
  entries: readonly BotComputerEntryResponse[],
): BotComputerFolder[] {
  const byName = new Map<string, BotComputerEntryResponse[]>();
  for (const entry of entries) {
    const slash = entry.path.indexOf('/');
    const top = slash < 0 ? '' : entry.path.slice(0, slash);
    const files = byName.get(top) ?? [];
    if (!byName.has(top)) byName.set(top, files);
    if (!entry.path.endsWith('/')) files.push(entry);
  }
  const rank = (name: string) => {
    if (name === '') return -1;
    const at = LAYOUT.indexOf(name);
    return at < 0 ? LAYOUT.length : at;
  };
  return [...byName.entries()]
    .map(([name, files]) => ({ name, files }))
    .filter((folder) => folder.files.length > 0)
    .sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
}
