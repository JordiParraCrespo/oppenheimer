/** The claude.ai account the inventory says `claude` is signed in as; null when none. */
export function claudeAccountOf(capabilities: unknown): string | null {
  if (typeof capabilities !== 'object' || capabilities === null) return null;
  const account: unknown = Reflect.get(capabilities, 'claudeAccount');
  return typeof account === 'string' && account !== '' ? account : null;
}
