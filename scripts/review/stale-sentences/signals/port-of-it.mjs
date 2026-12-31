/**
 * The comment on a port's method when it is the adapter's that changed: the
 * promise is written in `host.repository.port.ts`, and the change that breaks it
 * is in `host.repository.ts`.
 */
import { isProduction } from '../../../practices/support/paths.mjs';
import { byComment } from '../by-comment.mjs';
import { codeAbout, codeAt, textOf } from '../code.mjs';

export default function portOfIt({ tree, touched, sentences }) {
  const changed = methodsChanged(tree, touched);
  const comments = sentences.filter(
    ({ path, block }) => block.kind === 'comment' && changed.has(stemOf(path)),
  );
  return byComment(comments, (path) => {
    const lines = tree.read(path).split('\n');
    const methods = changed.get(stemOf(path)).filter((method) => method.path !== path);
    return (block) => {
      const code = codeAbout(lines, block);
      const name = code && methodIn(lines[code.declaration]);
      const method = methods.find((candidate) => candidate.name === name);
      if (!method) return null;
      return { strength: 1, why: `${name} changed in ${method.path.split('/').at(-1)}` };
    };
  });
}

/** `host` for each of `host.repository.ts`, `host.repository.port.ts` and `host.mapper.ts`. */
const stemOf = (path) => path.split('/').at(-1).split('.')[0];

/** The methods and functions whose code the change rewrites, `{ name, path }`, by the stem of their file. */
function methodsChanged(tree, touched) {
  const methods = touched.filter(isProduction).flatMap((path) => {
    const before = methodsIn(tree.before(path));
    const now = methodsIn(tree.read(path));
    return [...now]
      .filter(([name, code]) => before.has(name) && before.get(name) !== code)
      .map(([name]) => ({ name, path }));
  });
  return Map.groupBy(methods, ({ path }) => stemOf(path));
}

/** The code of each method of a file, by its name. */
function methodsIn(text) {
  const lines = (text ?? '').split('\n');
  const methods = new Map();
  lines.forEach((line, i) => {
    const name = methodIn(line);
    if (name) methods.set(name, textOf(lines, codeAt(lines, i)).join('\n'));
  });
  return methods;
}

const METHOD =
  /^(?:export )?\s*(?:(?:default|public|protected|static|async|abstract|override|function) )*(\w+)(?:<[^>]*>)?\(.*[{(,;]$|^export const (\w+) = /;
const NOT_A_METHOD = new Set('if for while switch return constructor super catch'.split(' '));

function methodIn(line) {
  const [, method, constant] = METHOD.exec(line) ?? [];
  return NOT_A_METHOD.has(method) ? undefined : (method ?? constant);
}
