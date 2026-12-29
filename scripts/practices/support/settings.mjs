/**
 * The settings of the API, as `config/*.config.ts` declares them: which names a
 * namespace has, and what its schema says of each. And the calls that read one, by
 * a string that the compiler compares with nothing.
 */
import ts from 'typescript';
import { calledName, meaningsOf, namesIn, nodesUnder } from './statements.mjs';

const CONFIG_FILE = /^apps\/api\/src\/config\/[^/]+\.config\.ts$/;
const CONFIG = /^(this\.)?config(Service)?$/;

/** `configService.get('voice.sttModel')`, whatever it is asked for. */
export const isLookup = ({ expression: callee }, textOf) =>
  ts.isPropertyAccessExpression(callee) &&
  /^get(OrThrow)?$/.test(callee.name.text) &&
  CONFIG.test(textOf(callee.expression));

/** `maxRunSeconds: z.coerce.number()`, or the constant that says the same for several keys. */
function schemaOf({ initializer }, names) {
  if (!initializer || !ts.isIdentifier(initializer)) return initializer;
  return meaningsOf(initializer.text, initializer, names)[0]?.initializer;
}

/** The calls chained in `z.string().min(1).optional()`, the last one first. */
const chained = (node) =>
  node && ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
    ? [calledName(node), ...chained(node.expression.expression)]
    : [];

const isNameOfVariable = ({ initializer }) => initializer && ts.isStringLiteral(initializer);

/** Whether only the deployment gives a key its value: `optional()` in the schema, and nothing that fills it in. */
function mayBeMissing(places, names) {
  const isOptional = (place) => chained(schemaOf(place, names)).includes('optional');
  return (
    places.some(isOptional) && places.every((place) => isOptional(place) || isNameOfVariable(place))
  );
}

/** Whether the schema gives a key its value, or stops the start without one. What a `transform` leaves is not known. */
function isAlwaysThere(places, names) {
  const given = places.filter((place) => !isNameOfVariable(place));
  const isSure = (place) => {
    const { parent: schema } = place.parent;
    const own = schemaOf(place, names);
    return (
      ts.isCallExpression(schema) &&
      calledName(schema) === 'object' &&
      own !== undefined &&
      !chained(own).some((call) => ['optional', 'transform'].includes(call))
    );
  };
  return given.length > 0 && given.every(isSure);
}

/** Each namespace that `registerAs` makes, with every name that an object of its file has. */
export function namespaces(tree, parse) {
  const files = tree.list('apps/api/src/config').filter((path) => CONFIG_FILE.test(path));
  return new Map(
    files.flatMap((path) => {
      const source = parse(path, tree.read(path) ?? '');
      const names = namesIn(source);
      const places = Map.groupBy(
        nodesUnder(source, ts.isObjectLiteralElement),
        ({ name }) => name?.text,
      );
      const keys = new Map(
        [...places].map(([name, all]) => [
          name,
          { mayBeMissing: mayBeMissing(all, names), isAlwaysThere: isAlwaysThere(all, names) },
        ]),
      );
      const made = nodesUnder(
        source,
        (node) => ts.isCallExpression(node) && calledName(node) === 'registerAs',
      );
      return made.map((call) => [call.arguments[0].text, keys]);
    }),
  );
}
