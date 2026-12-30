import { Rule } from '../../../lib/rule-check.mjs';

const LIST = 'scripts/checks/api/structure/clock-readers.mjs';
const READ = String.raw`(?:Date\s*\.\s*now\s*\(\s*\)|new\s+Date\s*(?:\(\s*\))?\s*\.\s*(?:getTime|valueOf)\s*\(\s*\))`;
const READS_CLOCK = new RegExp(READ);
/** Dividing by a thousand is how epoch seconds are written, so it is no arithmetic. */
const ARITHMETIC = new RegExp(String.raw`${READ}\s*(?:[-+*%]|/(?!\s*1_?000\b))|[-+*/%]\s*${READ}`);
const NOT_HELD = /\/__tests__\/|\.spec\.ts$|\/migrations\//;

/** Prose may name `Date.now()`, and ` * Date.now()` is no product. */
const withoutComments = (source) =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

/**
 * Time is worked out with `Time` and `Duration`. Arithmetic on a raw epoch
 * number mixes units and says nothing of what it means, so a file that reads
 * the clock that way is named in `CLOCK_READS`, and even there the reading is
 * not added to. What a listed file does with a `now` it kept is a reviewer's to
 * judge.
 */
export class Clock extends Rule {
  *breaches() {
    const { src, files, clockReads } = this.tree;
    const unread = new Set(Object.keys(clockReads).map((name) => `${src}/${name}`));
    for (const { path, text } of files.filter((file) => !NOT_HELD.test(file.path))) {
      const code = withoutComments(text);
      if (!READS_CLOCK.test(code)) continue;
      const isListed = unread.delete(path);
      if (ARITHMETIC.test(code)) {
        yield {
          path,
          kind: 'clock-arithmetic',
          says: 'arithmetic on Date.now(). Use `this.clock.now().add(Duration.…)`, on the injected `Clock`, or `.since(…)`, and performance.now() for time that passes inside the process',
        };
      } else if (!isListed) {
        yield {
          path,
          kind: 'clock-read-unlisted',
          says: `reads Date.now(). Read the injected \`Clock\` (\`this.clock.now()\`), or take \`now\` as an argument; a file that must have the number is named, with its reason, in CLOCK_READS in ${LIST}`,
        };
      }
    }
    for (const path of unread) {
      yield {
        path,
        kind: 'stale-clock-read',
        says: `no longer reads Date.now() — delete its line of CLOCK_READS in ${LIST}`,
      };
    }
  }
}
