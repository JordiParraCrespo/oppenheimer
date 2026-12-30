// Cases for ../storage-through-the-account.grit. See README.md.
const accountStorage = { getItem: (_key: string): string | null => null };
const target = { sessionStorage: { getItem: (_key: string): string | null => null } };

export function direct(): (string | null)[] {
  return [
    // biome-ignore lint/plugin/storage-through-the-account: the window's store
    window.localStorage.getItem('a'),
    // biome-ignore lint/plugin/storage-through-the-account: through globalThis, optional
    globalThis.localStorage?.getItem('a') ?? null,
    // biome-ignore lint/plugin/storage-through-the-account: the bare global
    localStorage.getItem('a'),
    // biome-ignore lint/plugin/storage-through-the-account: the tab's store, bare
    sessionStorage.getItem('a'),
  ];
}

export function throughTheStore(): (string | null)[] {
  return [accountStorage.getItem('a'), target.sessionStorage.getItem('a')];
}
