/**
 * A client service that holds no use case: each of its methods hands what it
 * was given to the repository and returns the answer, so every new method is
 * written twice.
 */
import ts from 'typescript';
import { isProduction } from '../support/paths.mjs';

const SERVICE = /^packages\/frontend\/\w+\/src\/modules\/.*\.service\.ts$/;

/** `{ return this.repository.rename(id, name); }`, with what is handed on. */
const FORWARDS = /^\{\s*(?:return |await )*this\.\w*[rR]epository\.\w+\(([^()]*)\);\s*\}$/;

/** A list of arguments as it reads on one line, however the formatter broke it. */
const onOneLine = (list) => list.replace(/\s/g, '').replace(/,$/, '');

function onlyForwards(member) {
  if (!ts.isMethodDeclaration(member)) return false;
  const handedOn = FORWARDS.exec(member.body?.getText())?.[1];
  const given = member.parameters.map(({ name }) => name.getText()).join();
  return handedOn !== undefined && onOneLine(handedOn) === onOneLine(given);
}

export default {
  rule: 'packages/frontend/ARCHITECTURE.md#Add a module to a product package',
  fix: 'Delete the service and hand out the repository in its place, as `projects` does in packages/frontend/consumer/src/di/consumer-app.ts: the hooks read `app.projects` either way.',
  reads: (path) => isProduction(path) && SERVICE.test(path),
  on: {
    ClassDeclaration({ name, members }, file) {
      const methods = members.filter((member) => !ts.isConstructorDeclaration(member));
      if (methods.length === 0 || !methods.every(onlyForwards)) return;
      file.hit(name, `every method of \`${name.text}\` only calls the repository`);
    },
  },
};
