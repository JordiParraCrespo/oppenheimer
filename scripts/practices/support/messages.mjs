/** The copy, message by message: what `packages/translations` says in each language. */
import ts from 'typescript';

/** A language's file for one area. `index.json` and `browser.json` are put together from these. */
const AREA = /^packages\/translations\/([a-z]{2})\/(?!index|browser)\w+\.json$/;

export const isCopy = (path) => AREA.test(path);
export const languageOf = (path) => path.match(AREA)[1];

/** Each message of a file, as `{ key, text, line }`. */
export function messagesIn({ path, text }) {
  const source = ts.parseJsonText(path, text);
  const lineOf = (node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  const under = (object, above) =>
    object.properties.filter(ts.isPropertyAssignment).flatMap(({ name, initializer }) => {
      const key = [...above, name.text];
      if (ts.isObjectLiteralExpression(initializer)) return under(initializer, key);
      return [{ key: key.join('.'), text: initializer.text ?? '', line: lineOf(name) }];
    });
  const [broken] = source.parseDiagnostics;
  if (broken) throw new Error(`${path} is not valid JSON: ${broken.messageText}`);
  // An empty file and a list parse too.
  const messages = source.statements[0]?.expression;
  if (!messages || !ts.isObjectLiteralExpression(messages)) {
    throw new Error(`${path} holds no messages: write them in an object, \`{}\` for none`);
  }
  return under(messages, []);
}
