import { parseArgs } from 'node:util';

/** The value of `--<name> <value>` or `--<name>=<value>` on the command line; one with no value is a mistake, not an absent flag. */
export function arg(name: string, argv: readonly string[] = process.argv): string | undefined {
  const joined = argv.find((word) => word.startsWith(`--${name}=`));
  if (joined !== undefined) return joined.slice(`--${name}=`.length);
  const at = argv.indexOf(`--${name}`);
  if (at === -1) return undefined;
  const value = argv[at + 1];
  if (value === undefined || value.startsWith('--')) throw new Error(`--${name} needs a value.`);
  return value;
}

export function flag(name: string, argv: readonly string[] = process.argv): boolean {
  return argv.includes(`--${name}`);
}

/** An eval's own flags, by name: one that takes a value, or a switch. */
export type EvalFlags = Readonly<Record<string, 'string' | 'boolean'>>;

/** Refuses whatever is none of `flags`: a misspelled one would run the eval without what it asks for. */
export function refuseOtherFlags(flags: EvalFlags): void {
  const options = Object.fromEntries(Object.entries(flags).map(([name, type]) => [name, { type }]));
  // Strict by default: it throws for a word that is no option's.
  parseArgs({ options });
}
