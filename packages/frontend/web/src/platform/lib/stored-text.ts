import { accountStorage } from '@oppenheimer/frontend-core';

/**
 * Texts kept under `prefix + id` on this device, in memory and in the
 * browser's storage: a half-written message that should outlive leaving its
 * screen or reloading the page. An empty text is forgotten. Storage is a
 * convenience: when it is blocked (a private window, cleared site data) a
 * text lives as long as the tab.
 *
 * A store outside React, so whoever writes a text (a keystroke, a filled-in
 * suggestion, a send that consumed it) need not be mounted beside the field
 * that reads it (`useStoredText`). A text written or forgotten in another tab
 * of this browser is taken over here too, so a message sent there is not
 * still waiting in this one. `follow: false` is for a field that is not one
 * thing open twice: two tabs on New session are two tasks, and neither changes
 * under the person as the other is written. A reload finds the last written.
 */
export interface StoredTexts {
  /** The text kept for `id`: what was last written, or what this browser kept. */
  read(id: string): string;
  /** Writes the text for `id`; an empty one is forgotten. */
  write(id: string, text: string): void;
  /**
   * A field's own setter for `id`, for the account the tab is on now: what
   * lands late (a dictation still being written down) goes to the one it was
   * said for, whichever the tab is on by then. A function takes what is there.
   */
  setter(id: string): (next: string | ((current: string) => string)) => void;
  /** `setter` for ids that are not known yet, all of them the account's the tab is on now. */
  setters(): (id: string) => ReturnType<StoredTexts['setter']>;
  /**
   * Called as `text` starts on its way: returns what forgets it once it has
   * gone. What was written since stays, and the text is the account's that was
   * sending it, whichever account the tab is on by then.
   */
  sending(id: string, text: string): () => void;
  /**
   * Called before words leave `id`'s field: returns what puts the ones that did
   * not go back there, ahead of what has been written since, for the account
   * the tab was on.
   */
  returning(id: string): (text: string) => void;
  /** Called with the id whenever a text changes, here or in another tab; returns the unsubscribe. */
  subscribe(listener: (id: string) => void): () => void;
}

type Storage = Pick<typeof accountStorage, 'getItem' | 'setItem' | 'removeItem' | 'keyOf'>;

export function storedTexts(prefix: string, { follow = true } = {}): StoredTexts {
  const texts = new Map<string, string>();
  // What the browser's copy was when this tab last read or wrote it; not the text held, where a write was refused.
  const copies = new Map<string, string>();
  const listeners = new Set<(id: string) => void>();

  // Held in memory by the key as stored, which names the tab's account: a
  // switch never shows one account's half-written text to another.
  const held = (id: string, storage: Storage) => storage.keyOf(prefix + id) ?? prefix + id;

  function stored(id: string, storage: Storage): string {
    try {
      return storage.getItem(prefix + id) ?? '';
    } catch {
      return '';
    }
  }

  function store(id: string, text: string, storage: Storage): void {
    const at = held(id, storage);
    try {
      if (text) {
        storage.setItem(prefix + id, text);
        copies.set(at, text);
      }
      // Another tab's text, written since, is not this one's to forget.
      else if (storage.getItem(prefix + id) === copies.get(at)) storage.removeItem(prefix + id);
    } catch {
      // Blocked storage keeps the text in memory only.
    }
  }

  function read(id: string, storage: Storage = accountStorage): string {
    const at = held(id, storage);
    let text = texts.get(at);
    if (text === undefined) {
      text = stored(id, storage);
      copies.set(at, text);
      texts.set(at, text);
    }
    return text;
  }

  function write(id: string, text: string, storage: Storage = accountStorage): void {
    if (read(id, storage) === text) return;
    texts.set(held(id, storage), text);
    store(id, text, storage);
    for (const listener of listeners) listener(id);
  }

  function takeOver({ key }: StorageEvent): void {
    // `key` is null when another tab cleared the whole storage.
    const changed = key === null ? [...texts.keys()] : [key];
    const own = held('', accountStorage);
    for (const at of changed) {
      if (!texts.delete(at) || !at.startsWith(own)) continue;
      for (const listener of listeners) listener(at.slice(own.length));
    }
  }
  if (follow && typeof window !== 'undefined') window.addEventListener('storage', takeOver);

  const setters: StoredTexts['setters'] = () => {
    const storage = accountStorage.bound();
    return (id) => (next) =>
      write(id, typeof next === 'function' ? next(read(id, storage)) : next, storage);
  };

  return {
    read: (id) => read(id),
    write: (id, text) => write(id, text),
    setter: (id) => setters()(id),
    setters,
    sending(id, text) {
      const storage = accountStorage.bound();
      return () => {
        if (read(id, storage) === text) write(id, '', storage);
      };
    },
    returning(id) {
      const storage = accountStorage.bound();
      // What it has put back so far, still at the field's start: the next goes after it.
      let back = '';
      return (text) => {
        const now = read(id, storage);
        if (!now.startsWith(back)) back = '';
        const since = now.slice(back.length).replace(/^\n/, '');
        back = [back, text].filter(Boolean).join('\n');
        write(id, [back, since].filter(Boolean).join('\n'), storage);
      };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
