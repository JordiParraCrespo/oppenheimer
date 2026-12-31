/** The value after `--<name>` on the command line; one with no value is a mistake, not an absent flag. */
export function arg(name: string, argv: readonly string[] = process.argv): string | undefined {
  const at = argv.indexOf(`--${name}`);
  if (at === -1) return undefined;
  const value = argv[at + 1];
  if (value === undefined || value.startsWith('--')) throw new Error(`--${name} needs a value.`);
  return value;
}

export function flag(name: string, argv: readonly string[] = process.argv): boolean {
  return argv.includes(`--${name}`);
}

/** Refuses a flag that is none of `names`: a misspelled one would run the eval without what it asks for. */
export function refuseOtherFlags(
  names: readonly string[],
  argv: readonly string[] = process.argv,
): void {
  const other = argv.find((each) => each.startsWith('--') && !names.includes(each.slice(2)));
  if (other) {
    const known = names.map((name) => `--${name}`).join(', ');
    throw new Error(`${other} is no flag of this eval. It takes ${known}.`);
  }
}
