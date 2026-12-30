import { FileRule } from '../../../lib/rule-check.mjs';

const LINE_CAP = 120;
const HANDLER = /\/(commands|queries)\/[^/]+\/[^/]+\.(command-handler|query-handler)\.ts$/;

/** A handler orchestrates. */
export class Handlers extends FileRule {
  files() {
    return this.tree.moduleFiles.filter(({ path }) => HANDLER.test(path));
  }

  *breachesIn({ lineCount }) {
    if (lineCount <= LINE_CAP) return;
    yield {
      kind: 'handler-over-cap',
      says: `${lineCount} lines; a handler orchestrates (cap ${LINE_CAP}). Push the rules into the domain and the I/O behind a port`,
    };
  }
}
