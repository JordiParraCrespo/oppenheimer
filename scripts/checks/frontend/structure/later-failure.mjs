import { Rule } from '../../../lib/rule-check.mjs';

const SUSPENSE_READ = /\buseSuspense[A-Z]\w*(?=\()/;
/**
 * A component where a refetch that fails changes nothing on screen (a form
 * seeded once, a filter row) says why on a comment of its own, instead of
 * drawing an alert the reader cannot act on.
 */
const NOT_DRAWN = /\/\/ A refetch that fails is not drawn here: \S/;

/**
 * A Suspense read throws only its first failure, to the boundary above it; a
 * refetch that fails over data already drawn is `error` on the read, and
 * nothing shows it unless the component that reads does. So an app file that
 * reads through a product package's `useSuspense…` hook says it too, in the
 * app's own way (`laterFailure`). A tripwire on the file, not a proof that what
 * is drawn is that `error`.
 */
export class LaterFailure extends Rule {
  *breaches() {
    for (const app of this.tree.apps) {
      const { said, unsaid, example } = app.laterFailure;
      for (const { path, text, code } of this.tree.sourcesOfApp(app)) {
        const [hook] = SUSPENSE_READ.exec(code) ?? [];
        if (!hook || said.test(code) || NOT_DRAWN.test(text)) continue;
        yield {
          path,
          kind: 'later-failure-is-said',
          says: `reads through ${hook} and ${unsaid} — a refetch that fails over drawn data does not throw; show the read's \`error\` beside the data, as ${example} does, or say why it is not drawn (\`// A refetch that fails is not drawn here: …\`)`,
        };
      }
    }
  }
}
