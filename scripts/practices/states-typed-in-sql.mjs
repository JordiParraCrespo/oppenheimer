/**
 * Which states count as open, live or ended is the domain's to say. Typed into a
 * query, it is said twice: a state added later is missed there, and no spec of
 * the domain can see it.
 */
import ts from 'typescript';
import { isApi, isProduction } from './support/paths.mjs';

const STATE = `'[\\w-]+'`;
/** `status <> 'done'`, `"state" IN ('starting', 'open')`. One state, by its name, is no group. */
const COMPARED = `"?\\b(?:status|state|outcome|kind)"?\\s*(?:(?:<>|!=)\\s*${STATE}|(?:NOT IN\\s*\\(\\s*${STATE}|IN\\s*\\(\\s*${STATE}\\s*,)[^)]*\\))`;
/** `('queued', 'running')`, all there is in a text: the group with a name in the repository. */
const NAMED = `(?<=^.)\\(\\s*${STATE}(?:\\s*,\\s*${STATE})+\\s*\\)(?=.$)`;
const GROUP = new RegExp(`${COMPARED}|${NAMED}`, 'gi');

const isText = (node) =>
  ts.isStringLiteralLike(node) ||
  ts.isTemplateHead(node) ||
  ts.isTemplateMiddleOrTemplateTail(node);

export default {
  rule: '.agents/rules/nestjs-architecture.md#Domain layer',
  fix: 'Name the group in `domain/`, beside the states, and hand it to the query, as `bot-turn.repository.ts` does with `ENDED_TURN_STATUSES`: `turn.status IN (:...ended)` in a query builder, `status = ANY($2)` in SQL, and `status <> ALL($2)` for all but those. A partial index still serves it: TypeORM names no statement, so Postgres plans each with its values.',
  excusable: true,
  /** An index in an entity takes no values: it has to spell its states out. */
  reads: (path) => isApi(path) && isProduction(path) && !path.endsWith('.orm-entity.ts'),
  file(file) {
    (function walk(node) {
      for (const [group] of isText(node) ? node.getText().matchAll(GROUP) : [])
        file.hit(node, `a group of states typed into a query: ${group}`);
      ts.forEachChild(node, walk);
    })(file.source);
  },
};
