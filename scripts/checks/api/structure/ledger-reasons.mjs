import { Rule } from '../../../lib/rule-check.mjs';

/** A known violation says what it is waiting for. */
export class LedgerReasons extends Rule {
  *breaches() {
    for (const { path, kind, reason } of this.tree.ledger) {
      if (typeof reason === 'string' && reason.trim() !== '') continue;
      yield {
        path,
        kind: 'ledger-entry-without-reason',
        says: `its line in LEDGER for \`${kind}\` carries no reason — say what it is waiting for, or fix the file`,
      };
    }
  }
}
