import { FileRule } from '../../../lib/rule-check.mjs';

const LINE_CAP = 300;
/** An import of a domain event class: `…/domain/events/<name>.domain-event`. */
const DOMAIN_EVENT_IMPORT = /^\s*import\s[^;]*?from\s+['"][^'"]*\.domain-event['"]/m;

/**
 * A mapper translates: domain ↔ persistence ↔ response, and an adapter's shape
 * into domain input. What the domain decides — the entries a request owes a
 * log, the events an aggregate raises — is built in the domain, so a mapper
 * imports no domain event. And it has a cap, because a mapper past it has
 * started holding rules.
 */
export class Mappers extends FileRule {
  files() {
    return this.tree.moduleFiles.filter(({ name }) => name.endsWith('.mapper.ts'));
  }

  *breachesIn({ text, lineCount }) {
    if (lineCount > LINE_CAP) {
      yield {
        kind: 'mapper-over-cap',
        says: `${lineCount} lines; a mapper translates between shapes (cap ${LINE_CAP}). Rules and builders belong in domain/, and a member table can have a mapper of its own`,
      };
    }
    if (DOMAIN_EVENT_IMPORT.test(text)) {
      yield {
        kind: 'mapper-imports-domain-event',
        says: 'imports a domain event. A mapper maps; the aggregate raises its events and the domain builds what it owes (domain/*.entity.ts or *.factory.ts)',
      };
    }
  }
}
