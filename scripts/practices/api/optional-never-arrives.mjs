/**
 * Nest finds what it hands to a constructor or a property by the class that the
 * compiled code names, and only a class that is imported as a value, and written
 * alone, is named there. A dependency it needs then stops the API from starting.
 * An `@Optional()` one is `undefined`, and nobody is told.
 */
import ts from 'typescript';
import { typesImportedBy } from '../support/imports.mjs';
import { isBackend, isProduction } from '../support/paths.mjs';

/** The types that a file declares: `interface Cache`, `type Cache = CacheService`. */
const typesDeclaredIn = ({ statements }) =>
  statements
    .filter((each) => ts.isInterfaceDeclaration(each) || ts.isTypeAliasDeclaration(each))
    .map(({ name }) => name.text);

function hitWhatNeverArrives(node, file) {
  const decorators = (ts.getDecorators(node) ?? []).map(file.textOf).join(' ');
  // `@Inject()` names no token: it asks for the class that the type names.
  if (!decorators.includes('@Optional(') || /@Inject(?!\(\))/.test(decorators)) return;
  const name = node.type?.typeName?.getText();
  const types = new Set([...typesImportedBy(file.source), ...typesDeclaredIn(file.source)]);
  if (name && !name.endsWith('Port') && !types.has(name.split('.')[0])) return;
  const type = file.textOf(node.type ?? node.name);
  file.hit(node, `an optional \`${type}\`, which names no class and is always \`undefined\``);
}

export default {
  rule: '.agents/rules/nestjs-di.md#NEVER use `import type` for DI-injected classes',
  fix: 'Import the class as a value and write it alone, `@Optional() cache?: CacheService`, as `voice/infrastructure/groq-speech.gateway.ts` does. A port is an interface and has no class to find: name its token beside it, `@Optional() @Inject(SESSION_INTERACTION)`, as `relay/infrastructure/browser-attach.gateway.ts` does.',
  reads: (path) => isBackend(path) && isProduction(path),
  on: { Parameter: hitWhatNeverArrives, PropertyDeclaration: hitWhatNeverArrives },
};
