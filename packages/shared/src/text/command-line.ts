/** An argument as a shell would need it written: bare when it is plain, in single quotes otherwise. */
function quoted(arg: string): string {
  return /^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", `'\\''`)}'`;
}

/**
 * A program and its arguments as the one line a person would type, so what
 * you are asked to approve and what the chat says ran read the same.
 */
export function commandLine(argv: readonly string[]): string {
  return argv.map(quoted).join(' ');
}
