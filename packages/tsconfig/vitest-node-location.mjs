/**
 * Gives a spec under `// @vitest-environment node` the page address its files
 * expect. Vitest rewrites `new URL('./file', import.meta.url)` to resolve
 * against `self.location` for jsdom, and a file it rewrote there is reused as
 * is in a node spec, where `self` does not exist: a spec that reached the
 * mascots' files passed alone and failed beside others.
 */
if (typeof globalThis.self === 'undefined') {
  globalThis.self = { location: new URL('http://localhost:3000/') };
}
