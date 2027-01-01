/**
 * A setting is read by a string that nothing compares with the settings there
 * are. A namespace no `ConfigModule` loads, and a key that was renamed, answer
 * `undefined`, which reads as a feature nobody switched on. A spec that writes its
 * own `ConfigService` answers both.
 *
 * Three more ways to read one are refused here. `getOrThrow` on a key that a
 * deployment may leave out stops what was to go on without it. A module that reads
 * `process.env` gets the text no `config/*.config.ts` has parsed, or refused at
 * boot. A lookup in a handler's `execute()`, or in a method it calls, puts a key and
 * its default between the lines that decide.
 */
import ts from 'typescript';
import { isApi, isProduction } from '../support/paths.mjs';
import { isLookup, namespaces } from '../support/settings.mjs';
import { calledName, functionAround, nodesUnder } from '../support/statements.mjs';

const HANDLER = /-handler\.ts$/;

/** A file in a folder of a module. What a `*.config.ts` there sets up runs before Nest, and has only the environment. */
const IN_A_MODULE = /^apps\/api\/src\/(?!config\/|database\/)[^/]+\/(?!.*\.config\.ts$)/;

/** What the modules hand to `ConfigModule`: `load: [appConfig, …]`. */
function loadedConfigs(tree, parse) {
  const modules = tree.list('apps/api/src').filter((path) => path.endsWith('.module.ts'));
  return modules
    .map((path) => [path, tree.read(path) ?? ''])
    .filter(([, text]) => text.includes('ConfigModule.'))
    .flatMap(([path, text]) => nodesUnder(parse(path, text), ts.isIdentifier))
    .filter(({ parent }) => ts.isArrayLiteralExpression(parent))
    .map(({ text }) => text);
}

/** What is wrong with `voice.sttModel`, as `get` or `getOrThrow` reads it; undefined when nothing is. */
function faultOf(setting, reader, known) {
  const [namespace, ...key] = setting.split('.');
  const keys = known.get(namespace);
  if (!keys) return `no namespace is called \`${namespace}\``;
  const unknown = key.find((part) => !keys.has(part));
  if (unknown) return `\`${namespace}\` has no \`${unknown}\``;
  const isMissed = reader === 'getOrThrow' && keys.get(key.at(-1))?.mayBeMissing;
  return isMissed
    ? `\`${setting}\` may be missing, and \`getOrThrow\` throws without it`
    : undefined;
}

export default {
  rule: '.agents/rules/api-config.md#Reading config in services — private getters, not inline lookups',
  fix:
    'Add the namespace to `load` in `apps/api/src/app.module.ts`, and read a key as its `config/*.config.ts` spells it, in a `private get` that `execute()` reads. ' +
    'One that may be missing is read with `get`, and what needs it answers that it is not set up.',
  reads: (path) => isApi(path) && isProduction(path),
  prepare: (tree, { parse }) => ({
    loaded: loadedConfigs(tree, parse),
    known: namespaces(tree, parse),
  }),
  on: {
    VariableDeclaration({ name, initializer }, { facts, hit }) {
      if (!initializer || !ts.isCallExpression(initializer)) return;
      if (calledName(initializer) !== 'registerAs' || facts.loaded.includes(name.text)) return;
      hit(name, `\`${name.text}\` is in no \`load\`, so every read of it answers \`undefined\``);
    },
    CallExpression(node, { path, facts, textOf, hit }) {
      if (!isLookup(node, textOf)) return;
      const method = HANDLER.test(path) && functionAround(node);
      if (method) hit(node, `a setting looked up in the middle of \`${method.name.text}()\``);
      const [setting] = node.arguments;
      if (!setting || !ts.isStringLiteral(setting)) return;
      const fault = faultOf(setting.text, calledName(node), facts.known);
      if (fault) hit(setting, fault);
    },
    PropertyAccessExpression(node, { path, textOf, hit }) {
      if (textOf(node) !== 'process.env' || !IN_A_MODULE.test(path)) return;
      hit(node, `\`${textOf(node.parent)}\`, read past the settings`);
    },
  },
};
