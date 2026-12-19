# Pagination campaign ledger

Where the campaign stands. Classes are the skill's: **paged**,
**browser-paged**, **capped**, **fixed limit**, **whole**. Paths are under
`apps/web/src/features/` for screens and `apps/api/src/` for handlers;
endpoints drop the `/api/v1` prefix. Inventory taken 2026-12-19.

## Passes

| Pass | Scope | Lists moved | Guard |
| --- | --- | --- | --- |
| 0 (2026-12-19) | The skill, this ledger, the rule line in `frontend-ui.md` ("The page is the server's too") | none | the rule; `/frontend-audit` reads for it |

## Paged today

| List | Endpoint | Notes |
| --- | --- | --- |
| An automation's runs (`automations/sections/runs-table.tsx`) | GET /automation-runs | the worked example; its response is `{ items, total, page, limit, counts }`, not `{ data, meta }`, and its schema declares its own `page`/`limit` instead of extending `paginationSchema` |
| A bot's chat history (`bots/sections/bot-chat-history.tsx`) | GET /bots/:id/conversation | keyset on `before`, loads older on scroll up; a cursor by nature |
| A session's events, transcript and cloud chat | GET /sessions/:id/events, /transcript, /cloud-chat | cursor walks; a feed by nature |

## Not paged yet

Most important first. Each is a pass, or part of one.

| List | Screen | Endpoint / handler | Class | Rows |
| --- | --- | --- | --- | --- |
| Analytics breakdown (sessions, tasks, projects) | `analytics/sections/analytics-breakdown.tsx` | GET /analytics, `analytics/queries/find-analytics` | browser-paged (`pageOf`, `AnalyticsPager`) and capped (`ANALYTICS_MAX_SESSIONS` 500, `sessionsTruncated`) | unbounded |
| Analytics → Sessions | `analytics/sections/sessions-breakdown.tsx`, `sessions-overview.tsx` | GET /analytics/sessions, `find-session-analytics` | browser-paged and capped (500, `truncated` callout) | unbounded |
| Analytics → AI tools | `analytics/sections/ai-tool-lists.tsx` | GET /analytics/tools, `find-tool-analytics` | browser-paged | one row per tool and MCP server |
| Plan tasks (board, todo, milestones, calendar, rail, inbox) | `tasks/sections/board-columns.tsx`, `todo-list.tsx` | GET /tasks, `tasks/queries/find-tasks` (`task.repository.ts` `findAll`, no take) | whole | unbounded |
| Work analytics | `tasks/sections/work-analytics-overview.tsx`, `work-breakdown.tsx` | GET /plan/analytics, `find-work-analytics` | capped (`WORK_ANALYTICS_MAX_TASKS` 2,000, `WORK_ANALYTICS_MAX_MILESTONES` 20, callouts) | unbounded |
| Inbox | `inbox/sections/inbox-list.tsx`, `hooks/use-inbox-listing.ts` | GET /inbox/reports (`INBOX_REPORTS_MAX` 100), /inbox/marks (`INBOX_MARKS_MAX` 1,000), /bot-approvals (`WORKSPACE_BOT_APPROVALS_MAX` 100), /bot-notices (`WORKSPACE_BOT_NOTICES_MAX` 50) | capped, and says nothing | grows |
| Inbox failed runs | `packages/frontend/consumer/src/react/inbox.queries.ts` (`FAILED_RUNS`) | GET /automation-runs | fixed limit (100) | grows |
| Pull-request queue | `pull-requests/sections/queue-table.tsx`, `lib/queue-filter.ts` | GET /pulls, `find-pull-requests` (GitHub walk, `MAX_PAGES` 30 × 100) | browser-paged (`QUEUE_PAGE_SIZE` 10) with facets filtered in the browser | grows with watched repos |
| WhatsApp chats | `whatsapp/sections/whatsapp-chats.tsx`, `lib/chat-filter.ts` | GET /whatsapp/accounts/:id/chats, `whatsapp-chat-routes.resolver.ts` | browser-paged (`CHATS_PAGE_SIZE` 25) and capped (`WHATSAPP_CHAT_ROUTES_MAX` 1,000, silent) | up to 1,000 |
| A bot's document revisions | `bots/sections/bot-revisions.tsx` | GET /bots/:id/documents/:name/revisions | capped (sends no limit, gets `BOT_REVISIONS_PAGE_DEFAULT` 50; no "older") | grows |
| A bot's approvals | bots repository `findBotApprovals` | GET /bots/:id/approvals | capped (`BOT_APPROVALS_PAGE_MAX` 50) | grows |
| A bot's follow-ups | `bots/sections/bot-activity-panel.tsx` | GET /bots/:id/follow-ups | capped (`FOLLOW_UPS_LIMIT` 50; the panel shows 3) | grows |
| Scheduled mail | `mail/sections/scheduled-mail.tsx` | GET /mail/scheduled | capped (`SCHEDULED_LIST_MAX` 100, silent) | small to medium |
| Person memory | `bots/sections/person-facts.tsx` | GET /bot-memory/person, `find-person-memory` | whole | grows |
| Automations | `automations/sections/automations-table.tsx` | GET /automations | whole | grows |
| Bot routines | `automations/sections/bot-routines-table.tsx` | GET /automations/routines | whole | grows |
| Watched repositories | `pull-requests/sections/watched-repositories.tsx` | GET /pulls/repositories | whole | medium |
| Review sessions | `pull-requests/sections/review-sessions-list.tsx` | GET /pulls/review-sessions | whole | small to medium |

## Search, not pages

Pickers over a list that grows: the fix is `ChipSelect`'s `onQueryChange`
asking the API, not a foot (`frontend-ui.md`, "A picker over a list the
workspace grows is an autocomplete"). Each filters in the browser today:

- the watched-repository search (`pull-requests/…/watch-repository-search.tsx`),
  GET /pulls/repositories;
- the link-session picker, over `useSessions`;
- the repository and branch pickers, GET /installations/:id/repositories and
  …/branches (a cached GitHub walk, `MAX_PAGES` 100).

## Whole by nature

Short by what they are, or capped on write so the read is everything; they
stay whole:

- artifacts (`ARTIFACTS_PER_WORKSPACE_MAX` 200, enforced on write), a bot's
  memory (`BOT_MEMORY_FACTS_MAX` 500 per bot, on write), a bot's skills (50);
- hosts, projects, bots and bot groups, a bot's documents, milestones,
  installations, profile devices, organizations;
- model providers (10), Gmail (5), Google Calendar (5), Telegram (3),
  WhatsApp accounts (3), device accounts (5), a session's ports and windows;
- the calendar (bounded by its range, `CALENDAR_RANGE_MAX_DAYS` 62);
- per-bot and per-model analytics rows (one row each, no pager).

Projects and milestones are here on the guess that a workspace keeps tens of
them; a workspace past a hundred moves them to "Not paged yet".

## Next

1. **The Analytics tables** (breakdown, Sessions, AI tools): the screen that
   started the campaign. The API layer pages the breakdown by group and range
   and keeps the cards' totals as SQL aggregates over every session; the
   500 cap, `sessionsTruncated`, `truncated` and their copy go; the console
   drops `pageOf` and `AnalyticsPager` for a server page drawn with the same
   foot. A stack: API, then console.
2. **The inbox**: four capped reads and one fixed limit, all silent today.
3. **The pull-request queue**: needs a call first (below).
4. **Plan tasks**, then work analytics.
5. The bot lists (revisions, approvals, follow-ups), scheduled mail, WhatsApp
   chats, person memory.
6. Automations, routines, watched repositories, review sessions.
7. Runs onto `{ data, meta }` and `paginationSchema`, so the worked example
   follows the rule.
8. The pickers in "Search, not pages".

## Open calls

Each is the user's before the pass that needs it.

- **The sessions sidebar walks every page on purpose.** GET /sessions pages
  (keyset and offset), but `SessionsRepository.findAll()` follows
  `nextCursor` to the end, and the sidebar groups, searches and filters in
  the browser. Paging it means server-side grouping and search. Keep it
  whole, or page it?
- **The pull-request queue comes from GitHub**, walked whole on each read.
  Paging it means storing open pull requests (or caching the walk) so SQL
  can page and filter them. Worth it, or leave it browser-paged?
- **The Plan board shows every task by column.** Pages per column, a "show
  more" per column, or a cap on done tasks?
