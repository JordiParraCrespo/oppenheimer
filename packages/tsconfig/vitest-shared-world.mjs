import { afterAll, beforeAll, vi } from 'vitest';

/**
 * What a spec in a project with `isolate: false` must leave as it found it,
 * because the next file in its worker runs in the same process: `process.env`,
 * the real timers and the well-known globals below. {@link guardSharedWorld}
 * snapshots it before a file and restores it after.
 */
const GLOBALS = [
  'fetch',
  'WebSocket',
  'setTimeout',
  'setInterval',
  'Date',
  'crypto',
  'window',
  'document',
];

export function snapshotWorld() {
  return {
    env: { ...process.env },
    globals: new Map(GLOBALS.map((name) => [name, globalThis[name]])),
  };
}

/**
 * Puts back everything a file changed, so the next file sees the world as it
 * was, and answers what had leaked.
 */
export function restoreWorld(world) {
  // `unstubEnvs`/`unstubGlobals` undo a stub before the next test, so the
  // last test's stubs are still in place here; they are not leaks.
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  const leaks = [];
  if (vi.isFakeTimers()) {
    vi.useRealTimers();
    leaks.push('fake timers are still installed');
  }
  const keys = new Set([...Object.keys(world.env), ...Object.keys(process.env)]);
  for (const key of keys) {
    if (process.env[key] === world.env[key]) continue;
    leaks.push(`process.env.${key} changed`);
    const original = world.env[key];
    if (original === undefined) delete process.env[key];
    else process.env[key] = original;
  }
  for (const [name, original] of world.globals) {
    if (globalThis[name] === original) continue;
    leaks.push(`globalThis.${name} was replaced`);
    if (original === undefined) {
      delete globalThis[name];
      continue;
    }
    Object.defineProperty(globalThis, name, {
      value: original,
      writable: true,
      configurable: true,
    });
  }
  return leaks;
}

/** The error a leaking file fails with: what leaked, and how to stop it. */
export function leakError(leaks) {
  return new Error(
    `This file leaks into the next one in its worker: ${leaks.join('; ')}. ` +
      'Restore it in afterEach (vi.useRealTimers(), or vi.stubEnv/vi.stubGlobal, ' +
      'which the config undoes, instead of assigning by hand). A file that needs ' +
      'a module mock calls vi.mock in the spec itself, which moves it to the ' +
      'isolated project.',
  );
}

/**
 * For a setup file: puts the world back after each file and fails the file
 * that changed it, instead of letting a later, unrelated file go red.
 *
 * @param {(world: { env: Record<string, string | undefined> }) => void} [forget]
 *   puts back, without a complaint, what the files change by design
 */
export function guardSharedWorld(forget) {
  let world;

  beforeAll(() => {
    world = snapshotWorld();
  });

  afterAll(() => {
    forget?.(world);
    const leaks = restoreWorld(world);
    if (leaks.length > 0) throw leakError(leaks);
  });
}
