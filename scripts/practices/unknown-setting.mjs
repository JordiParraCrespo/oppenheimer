/**
 * A setting is read by a string that nothing compares with the settings there
 * are. A namespace no `ConfigModule` loads, and a key that was renamed, answer
 * `undefined`, which reads as a feature nobody switched on. A spec that writes its
 * own `ConfigService` answers both.
 */
import ts from 'typescript';
import { isApi, isProduction } from './support/paths.mjs';
import { calledName, nodesUnder } from './support/statements.mjs';

const CONFIG_FILE = /^apps\/api\/src\/config\/[^/]+\.config\.ts$/;
const CONFIG = /^(this\.)?config(Service)?$/;

const callsIn = (node, name) =>
  nodesUnder(node, (at) => ts.isCallExpression(at) && calledName(at) === name);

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

/** Each namespace `registerAs` makes, with every name an object of its file has. */
function namespaces(tree, parse) {
  const files = tree.list('apps/api/src/config').filter((path) => CONFIG_FILE.test(path));
  return new Map(
    files.flatMap((path) => {
      const source = parse(path, tree.read(path) ?? '');
      const keys = new Set(
        nodesUnder(source, ts.isObjectLiteralElement).map(({ name }) => name?.text),
      );
      return callsIn(source, 'registerAs').map((call) => [call.arguments[0].text, keys]);
    }),
  );
}

/** What is wrong with `voice.sttModel`; undefined when a namespace has it. */
function faultOf(setting, known) {
  const [namespace, ...key] = setting.split('.');
  const keys = known.get(namespace);
  if (!keys) return `no namespace is called \`${namespace}\``;
  const unknown = key.find((part) => !keys.has(part));
  return unknown && `\`${namespace}\` has no \`${unknown}\``;
}

export default {
  rule: '.agents/rules/api-config.md#Reading config in services — private getters, not inline lookups',
  fix: 'Add the namespace to `load` in `apps/api/src/app.module.ts`, and read a key as its `config/*.config.ts` spells it.',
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
    CallExpression({ expression: callee, arguments: [setting] }, { facts, textOf, hit }) {
      if (!ts.isPropertyAccessExpression(callee) || !setting) return;
      const isRead =
        /^get(OrThrow)?$/.test(callee.name.text) && CONFIG.test(textOf(callee.expression));
      if (!isRead || !ts.isStringLiteral(setting)) return;
      const fault = faultOf(setting.text, facts.known);
      if (fault) hit(setting, fault);
    },
  },
};
