const MAC = typeof navigator !== 'undefined' && /^Mac/.test(navigator.platform);

/** A shortcut as this computer writes it: `⌘S` on a Mac, `Ctrl S` elsewhere. */
export function shortcutLabel(key: string): string {
  return MAC ? `⌘${key}` : `Ctrl ${key}`;
}
