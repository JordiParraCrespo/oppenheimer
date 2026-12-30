import { basename } from 'node:path';

/** The root of a dialog: the web design system's, the web kit's and React Native's. */
const DIALOG = /<(?:Dialog|ConfirmDialog|Modal)\b/;

/** The kinds whose files do not repeat it in their name; a form is still called one. */
const KIND_SUFFIX = /^(?:screen|section|dialog|component|hook)$/;

/**
 * What a file of a feature is not, by the kind directory it is in: the table
 * "The anatomy of a feature" of the phone app's ARCHITECTURE.md, row by row. A
 * kit's concern has the same kinds and is held to the rows marked `inKits`; what
 * a module of the console holds is `module-layout.mjs`.
 * `is` takes the name of the kind directory, and the file.
 */
const MISPLACED = [
  {
    kind: 'no-barrel',
    is: (_, { name }) => /^index\.tsx?$/.test(name),
    says: 'no barrels inside a feature; a route imports the screen by its path',
  },
  {
    kind: 'plain-kebab-names',
    is: (folder, { name, isTypeScript }) => {
      const singular = folder.replace(/s$/, '');
      const repeats = KIND_SUFFIX.test(singular) && name.endsWith(`-${singular}.tsx`);
      return isTypeScript && (/[A-Z_]/.test(name) || repeats);
    },
    says: 'a file name is kebab-case and does not repeat its kind, which the directory says (dialogs/add-host.tsx, not AddHost.tsx or add-host-dialog.tsx)',
  },
  {
    kind: 'specs-in-tests',
    is: (folder, { isSpec }) => folder !== '__tests__' && isSpec,
    says: "a feature's specs are in its __tests__/ (apps/mobile/features/sessions/__tests__/session-filters.spec.ts)",
  },
  {
    kind: 'hooks-are-use',
    inKits: true,
    is: (folder, { name, isSpec }) => folder === 'hooks' && !isSpec && !/^use-.*\.tsx?$/.test(name),
    says: 'a file in hooks/ is named after its hook, use-*.ts (apps/mobile/features/sessions/hooks/use-chat-state.ts); what calls no hook goes in lib/',
  },
  {
    kind: 'lib-has-no-markup',
    inKits: true,
    is: (folder, { name, isSpec }) => folder === 'lib' && !isSpec && name.endsWith('.tsx'),
    says: 'lib/ holds types, mappers and constants in .ts files (apps/mobile/features/sessions/lib/session-filters.ts); markup is a component, in components/',
  },
  {
    // A placeholder draws the container of what it stands for, a dialog's too.
    kind: 'dialogs-in-dialogs',
    is: (folder, { name, code }) =>
      folder === 'components' && !name.endsWith('-skeleton.tsx') && DIALOG.test(code),
    says: 'a dialog is a file of dialogs/, one each, and owns its mutation (apps/web/src/hosts/dialogs/add-host.tsx); components/ holds what is drawn inside it',
  },
];

/** What breaks the table in the kind directory at `path`, which holds files alone. */
export function* misplacedIn(tree, path, { isKit = false } = {}) {
  const folder = basename(path);
  const { files, folders } = tree.entries(path);
  for (const name of folder === '__tests__' ? [] : folders) {
    const part = isKit ? 'concern' : 'feature';
    yield {
      path: `${path}/${name}`,
      says: `a kind directory holds files, never a sub-directory — a ${part} that wants one is two ${part}s`,
    };
  }
  const rows = MISPLACED.filter(({ inKits }) => inKits || !isKit);
  for (const file of files.map((name) => tree.file(`${path}/${name}`)))
    for (const { kind, says } of rows.filter(({ is }) => is(folder, file)))
      yield { path: file.path, kind, says };
}
