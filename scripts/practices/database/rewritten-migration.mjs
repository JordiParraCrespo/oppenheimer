/**
 * A migration on main ran already, and TypeORM knows it by its name: what is
 * changed in it, or in the first schema, reaches only the databases made
 * afterwards, and under another name it runs a second time. Its comments, its
 * `down()`, its imports, its types and its folder may change.
 *
 * So may all of one that fails on the rows of a deployment: it never ran there,
 * and a new one would wait behind it. The reason above its class answers for that
 * change alone. Once it is on main the migration ran, and the next change needs a
 * reason of its own.
 */
import ts from 'typescript';
import { classOf, isFirstSchema, isMigration, isUndoing } from '../support/migrations.mjs';
import { bareOf } from '../support/text.mjs';

/** The reasons above its class, by the line each starts on: a reviewer is asked about one that is added. */
function reasonsIn(source) {
  const migration = classOf(source);
  const above = source.text.slice(migration?.pos, migration?.getStart());
  return [...above.matchAll(/allow\(rewritten-migration\):.*/g)].map(([reason]) => bareOf(reason));
}

/** All that is under `node`, in brackets as it is nested, however it is laid out. */
function runUnder(node) {
  if (ts.isImportDeclaration(node) || isUndoing(node)) return '';
  const text = node.text?.replace(/\s+/g, ' ');
  // SQL says the same on lines of its own, which puts a space at the ends of its text.
  if (ts.isStringLiteralLike(node)) return JSON.stringify(text.trim());
  if (ts.isTemplateHead(node)) return JSON.stringify(text.trimStart());
  if (ts.isTemplateTail(node)) return JSON.stringify(text.trimEnd());
  const parts = [];
  ts.forEachChild(node, (child) => void parts.push(runUnder(child)));
  // `!`, `-` and `++` are no node of their own.
  return `${node.kind} ${node.operator}(${parts.filter(Boolean).join(' ') || text})`;
}

/** What a migration runs, once the compiler took out what only it reads. */
function runBy(source) {
  const { ESNext } = ts.ScriptTarget;
  const script = ts.transpile(source.text, { target: ESNext, module: ts.ModuleKind.ESNext });
  return runUnder(ts.createSourceFile('ran.js', script, ESNext, true));
}

/** What it says now and did not say on main; undefined when it is as it ran. */
function rewritten(then, now) {
  const [had, has] = [then, now].map((source) => classOf(source)?.name?.text);
  if (had !== has) return `was \`${had}\` on main, and runs a second time under another name`;
  return runBy(then) === runBy(now)
    ? undefined
    : 'is on main, and a database that ran it never runs what is changed here';
}

const reads = (path) => isMigration(path) || isFirstSchema(path);

export default {
  rule: '.agents/rules/database-design.md#Migrations',
  fix: 'Take the change back, and write it as a migration of its own: `pnpm migration:new <module> <PascalName>`. Only one that fails on the rows of a deployment is mended where it is: let it make the same schema, and say above its class what stopped it, `// allow(rewritten-migration): <why>`, for each change anew.',
  excusable: true,
  reads,
  prepare(tree, { parse }) {
    const edited = tree.changed().filter((path) => reads(path) && tree.before(path) !== null);
    return new Map(edited.map((path) => [path, parse(path, tree.before(path))]));
  },
  file({ path, source, facts, hit }) {
    const before = facts.get(path);
    const change = before && rewritten(before, source);
    if (!change) return;
    const [old, given] = [before, source].map(reasonsIn);
    const isSpent = given.length > 0 && given.every((reason) => old.includes(reason));
    const note = isSpent ? '; the reason above it is for what was changed the last time' : '';
    // The first schema ran on an empty database, where no row can stop it.
    hit(classOf(source) ?? 1, `${change}${note}`, { excusable: !isSpent && isMigration(path) });
  },
};
