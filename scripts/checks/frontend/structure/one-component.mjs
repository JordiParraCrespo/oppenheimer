import { FileRule } from '../../../lib/rule-check.mjs';

/** A tripwire on the usual top-level shapes, not a parser. */
const TOP_LEVEL_COMPONENT =
  /^(?:export\s+)?(?:default\s+)?(?:function\s+([A-Z]\w*)|class\s+([A-Z]\w*)\s+extends\s+(?:React\.)?(?:Pure)?Component\b|(function)\s*\(|const\s+([A-Z]\w*)\s*(?::(?:[^=]|=>)+)?=\s*(?:(?:<[^=]*>\s*)?\((?:[^()]|\([^()]*\))*\)\s*(?::[^=]*)?=>|\w+\s*=>|function\b|(?:React\.)?(?:memo|forwardRef)\s*[<(]))/gm;

/**
 * One component per file, in an app. Biome's `noNestedComponentDefinitions`
 * only sees a component declared inside another; two declared side by side
 * pass it, and the second one is always the one nobody finds. The kit is
 * exempt: a primitives file there exports a family meant to be read together
 * (`AuthLink`, `AuthBackLink`, …).
 */
export class OneComponent extends FileRule {
  files() {
    return this.tree.appSources.filter(({ name }) => name.endsWith('.tsx'));
  }

  *breachesIn({ text }) {
    const names = [...text.matchAll(TOP_LEVEL_COMPONENT)].map((match) =>
      match.slice(1).find(Boolean),
    );
    if (names.length <= 1) return;
    yield {
      kind: 'one-component-per-file',
      says: `${names.length} components (${names.join(', ')}) — one component per file; give each its own file`,
    };
  }
}
