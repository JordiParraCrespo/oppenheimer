/**
 * A port with no typed fake is stood in for by hand, once in each spec that needs it, and each of
 * those keeps passing when the port changes. The fake lists every method, and throws from the ones
 * a test gave no answer for.
 */
import { fakeFor, typedFakes } from '../support/fakes.mjs';
import { isApi } from '../support/paths.mjs';

export default {
  rule: 'apps/api/CONTRIBUTING.md#14. Tests',
  fix: "Add it to the module's `__tests__/<module>-ports.spec-support.ts`, made with `fakeOf` and listing every method, as `apps/api/src/users/__tests__/users-ports.spec-support.ts` does.",
  reads: (path) => isApi(path) && path.endsWith('.port.ts'),
  prepare: typedFakes,
  on: {
    InterfaceDeclaration({ name }, file) {
      if (!name.text.endsWith('Port') || fakeFor(name.text, file.facts)) return;
      file.hit(name, `\`${name.text}\` has no typed fake`);
    },
  },
};
