import copy from '@oppenheimer/translations/en/landing.json';

const REPOSITORY = 'https://github.com/JordiParraCrespo/oppenheimer';

export const site = {
  name: 'Oppenheimer',
  title: `Oppenheimer: ${copy.hero.title}`,
  description: copy.hero.body,
  ogImage: '/og/default.jpg',
} as const;

/** The repository, and the pages of it this site links to. */
export const repository = {
  source: REPOSITORY,
  guide: `${REPOSITORY}/blob/main/apps/docs/docs/guide/overview.md`,
  cliGuide: `${REPOSITORY}/blob/main/apps/docs/docs/guide/cli-and-mcp.md`,
  roadmap: `${REPOSITORY}/blob/main/product/roadmap.md`,
} as const;

/** The console's pages this site leads to. They live at another address. */
export const consoleLinks = {
  signIn: new URL('/login', __CONSOLE_URL__).href,
  createAccount: new URL('/register', __CONSOLE_URL__).href,
  privacy: new URL('/privacy', __CONSOLE_URL__).href,
  terms: new URL('/terms', __CONSOLE_URL__).href,
} as const;
