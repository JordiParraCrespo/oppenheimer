import { Plus, Settings2 } from '@oppenheimer/design-system-web/icons';
import type { NavItem, NavLink } from '@oppenheimer/frontend-web';
import type { BotSection } from '@oppenheimer/shared/schemas/bot';

/**
 * The workspace's destinations. There is one, New session, which the console
 * draws as the button above the session list rather than a nav row; the list
 * exists because the shell's sidebar and command palette read it through the
 * kit's `useAuthorizedNav`. Settings is the account menu's link (`USER_MENU`),
 * opening its own chrome (`routes/_authenticated/settings.tsx`).
 *
 * Every row is ungated: a workspace is personal, so its owner reaches every
 * session and host in it. A row that needs a permission takes its `policies`
 * from `ENDPOINT_POLICIES` in `@oppenheimer/shared/permissions`, keyed by the
 * route its screen reads (`ENDPOINT_POLICIES['GET /tokens']`), never a rule
 * list written here; the API's `endpoint-policies.spec.ts` holds the
 * controller to that same entry.
 */
export const NAV = [
  { to: '/sessions/new', icon: Plus, labelKey: 'newSession', policies: [] },
] as const satisfies readonly NavItem[];

/** The account menu's links, above appearance and language. */
export const USER_MENU = [
  { to: '/settings', icon: Settings2, labelKey: 'settings' },
] as const satisfies readonly NavLink[];

/**
 * Each section's bot chat route: a chat opens inside the section it was
 * clicked in, beside that section's own list, so the reader never leaves
 * it. Listed rather than built from the section's name, so a renamed or
 * missing route is a compile error.
 */
const SECTION_CHAT = {
  sessions: '/sessions/bots/$botId',
  automations: '/automations/bots/$botId',
  plan: '/plan/bots/$botId',
  pulls: '/pulls/bots/$botId',
} as const satisfies Record<BotSection, string>;

const EMPLOYEES_CHAT = '/bots/$botId';

/**
 * Where a bot's chat opens: in `section`, or in Employees when none is named.
 * `path` is the address, for a row that lights up while it is open.
 */
export function botChatDestination(section: BotSection | undefined, botId: string) {
  const to = section ? SECTION_CHAT[section] : EMPLOYEES_CHAT;
  return { to, params: { botId }, path: to.replace('$botId', botId) };
}

/** The section whose chat of `botId` is open at `pathname`; undefined when none is. */
export function sectionShowingChat(pathname: string, botId: string): BotSection | undefined {
  return (Object.keys(SECTION_CHAT) as BotSection[]).find(
    (section) => SECTION_CHAT[section].replace('$botId', botId) === pathname,
  );
}
