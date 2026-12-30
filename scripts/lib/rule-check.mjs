/**
 * What a check made of many rules is built on. Each rule is a class that says
 * what breaks it, and the check lists the classes:
 *
 *   class ShortFiles extends FileRule {
 *     files() { return this.tree.files; }
 *     *breachesIn(file) {
 *       if (file.lineCount > LINE_CAP) yield { kind: 'file-over-cap', says: 'split it' };
 *     }
 *   }
 *   class Layout extends RuleCheck {
 *     rules = [ShortFiles];
 *     read() { return { files: […] }; }
 *   }
 *
 * A breach is the `path` it is about and what it `says`, with the `line` where
 * there is one. Its `kind` is what a debt names, so that a message can be
 * reworded and the debt still holds what it held.
 */
import { Check } from './check.mjs';

export class Rule {
  /** `tree` is what the check read: every rule of it is given the same one. */
  constructor(tree) {
    this.tree = tree;
  }

  breaches() {
    throw new Error(`${this.constructor.name} does not say what breaks it`);
  }
}

/** A rule that reads one file at a time. */
export class FileRule extends Rule {
  files() {
    throw new Error(`${this.constructor.name} does not say which files it reads`);
  }

  /** What breaks it in `file`; a breach needs no `path` here. */
  breachesIn() {
    throw new Error(`${this.constructor.name} does not say what breaks it`);
  }

  *breaches() {
    for (const file of this.files())
      for (const breach of this.breachesIn(file)) yield { path: file.path, ...breach };
  }
}

const sentenceOf = ({ path, line, says }) => `${path}${line ? `:${line}` : ''}: ${says}`;
const keyOf = ({ path, kind }) => `${path}\0${kind}`;

export class RuleCheck extends Check {
  /** The classes of its rules. */
  rules = [];
  /**
   * The breaches that are known, as `{ path, kind }`. Each lets one breach pass,
   * and is itself one when there is none left: a debt only shrinks.
   */
  debt = [];
  /** Where the debt is written, for whoever has paid it. */
  debtFile = '';

  /** Reads what the rules are given. */
  read() {
    return this.checkout;
  }

  /** Each breach that is not owed, and each debt that has been paid, by path. */
  breaches() {
    this.tree = this.read();
    const owed = new Map(this.debt.map((entry) => [keyOf(entry), entry]));
    const found = this.rules
      .flatMap((OneRule) => [...new OneRule(this.tree).breaches()])
      .filter((breach) => !owed.delete(keyOf(breach)));
    const paid = [...owed.values()].map(({ path, kind }) => ({
      path,
      kind: 'paid-debt',
      says: `no longer breaks \`${kind}\`; take it out of ${this.debtFile}`,
    }));
    return [...found, ...paid].sort((one, other) => one.path.localeCompare(other.path));
  }

  problems() {
    return this.breaches().map(sentenceOf);
  }
}
