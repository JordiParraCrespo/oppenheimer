/** The apps and the platform kits that the rules beside this file read, and what is particular to each. */

/**
 * `folders` hold the app's own code, the ones its `arch` script reads. `keeps`
 * names what has code in a folder of the app: the folders that the rules on the
 * layers read by name, `__tests__` with the app's own specs, the files that start
 * it, and those that a tool reads or writes there.
 * `config` is the folder of what an app keeps beside its routes and modules:
 * configuration, nothing else. `console.ts` names the console's dialogs and
 * lists, which the kit's generic dialog slot and every module that opens one
 * share. The console's query client is a provider, so `query.ts` is the phone
 * app's alone.
 * `laterFailure` is how a component there says that a refetch failed over the
 * data it has drawn: `said` finds it, and `unsaid` words what one without it does.
 */
export const APPS = [
  {
    app: 'apps/web',
    folders: ['src'],
    keeps: {
      '.': ['src', 'vite.config.ts', 'vitest.config.ts', 'vitest.setup.ts'],
      src: ['__tests__', 'app.tsx', 'lib', 'main.tsx', 'providers', 'routeTree.gen.ts', 'routes'],
    },
    routes: 'src/routes',
    config: {
      folder: 'src/lib',
      files: ['oppenheimer.ts', 'auth-client.ts', 'nav.ts', 'console.ts'],
    },
    // Its modules sit directly under src/, in the unit layout; the phone app keeps features/.
    src: 'src',
    product: 'consumer',
    // `public`: pages that render no entity.
    allow: ['public'],
    kit: 'web',
    laterFailure: {
      said: /<ErrorAlert\b/,
      unsaid: 'draws no ErrorAlert',
      example: 'apps/web/src/automations/tables/automations-table/automations-table.tsx',
    },
  },
  {
    app: 'apps/mobile',
    folders: ['app', 'features', 'lib'],
    keeps: {
      '.': [
        '__tests__',
        'app',
        'app.config.ts',
        'features',
        'index.ts',
        'lib',
        'vitest.config.ts',
        'vitest.setup.ts',
      ],
    },
    routes: 'app',
    config: { folder: 'lib', files: ['oppenheimer.ts', 'auth-client.ts', 'query.ts'] },
    features: 'features',
    product: 'consumer',
    allow: [],
    kit: 'mobile',
    // Its kit has no part for one: a section draws the read's `error` as red
    // text, or hands the whole read to the component that does.
    laterFailure: {
      said: /\.(?:error|isError)\b|\{[^{}]*\b(?:error|isError)\b[^{}]*\}\s*=\s*useSuspense|\bconst (\w+) = useSuspense[\s\S]*=\{\1\}/,
      unsaid: 'never asks for its `error`',
      example: 'apps/mobile/features/sessions/sections/sessions-list.tsx',
    },
  },
];

/** The platform kits, documented like the apps they serve, and the kind directories of a concern there. */
export const KITS = [
  { kit: 'packages/frontend/web', kinds: ['dialogs', 'components', 'hooks', 'lib', '__tests__'] },
  {
    kit: 'packages/frontend/mobile',
    kinds: ['components', 'hooks', 'lib', '__tests__'],
    // The forms and the screens that a phone app mounts.
    also: { auth: ['forms', 'screens'] },
  },
];

/** The kind directories of a feature of the phone app. */
export const FEATURE_KINDS = [
  'screens',
  'sections',
  'dialogs',
  'forms',
  'components',
  'hooks',
  'lib',
  '__tests__',
];

/** Where a module of an app is, as a message says it. */
export const homeOf = ({ features, src }) => `${features ?? src}/<module>`;
