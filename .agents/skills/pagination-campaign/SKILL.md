---
name: pagination-campaign
description: "Repo-wide campaign that puts every list the console draws on server pagination: the API answers one page (page and limit in, the rows and the total out), the page lives in the URL, and the list's foot says where it is (\"11–20 of 64\") with the buttons either side. Ends the lists the API sends whole and the browser cuts into pages, the ones fetched with a fixed limit that drop what is past it, and the ones capped by a constant that hide the rest. Pass by pass, each with a ledger row and a pull request. Use when asked to run, continue or plan the pagination campaign, to paginate a list or a table, or when a list is found paging in the browser, capped, or showing a page of a list it never says is longer."
---

# Pagination campaign

A list the workspace grows is paged by the API. The Analytics breakdown
showed the shape this campaign ends: a pager reading "1–10 of 59" over a
list the API had sent whole, capped at `ANALYTICS_MAX_SESSIONS` (500), the
browser cutting it ten rows at a time (`pageOf`). It looked paginated and was
not: every row crossed the wire on every range change, the 501st session was
never counted, and the total the pager printed was the cap's, not the
workspace's.

`ledger.md` beside this file is where the campaign stands: every list the
console draws, how it is paged today, what each pass moved, and the open
calls.

## What a paginated list is

The automation runs list is the worked example, end to end
(`features/automations/lib/runs-search.ts`, `hooks/use-runs-filters.ts`,
`sections/runs-table.tsx`, `GET /api/v1/automation-runs`, the SQL in
`automation-run.repository.ts`'s `page()`). Its response predates the
shared wrapper; the wire shape below is the rule, and runs moves to it in
the ledger's turn:

- **The page is in the URL.** `page` is a key of the route's search schema,
  absent on page one; a change to what the list holds (a filter, a range, a
  grouping, a search) drops it, so the list opens on its first page
  (`frontend-ui.md`, "A list's query lives in the URL").
- **The request names the page.** The query hook sends `page` and `limit`
  and keys on both; the key a URL moves is read through `useDeferredValue`, so
  the page on screen stays while the next one loads (`frontend-ui.md`'s
  `QueryState` row).
- **The API answers one page.** The schema in `packages/shared` takes
  `page` (1 and up) and `limit` (a default and a maximum; the shared
  `paginationSchema`), the handler pushes
  both into SQL (`LIMIT`/`OFFSET`, or a keyset where the order is by a
  timestamp the reader scrolls), and the response is `{ data, meta }`
  (`PaginatedResponseDto`, `meta` from `toPageMeta`: `total`, `page`,
  `limit`, `totalPages`). A total is counted on the same filter as
  the rows; a sort is total (it ends on the id), so a row never sits on two
  pages or none.
- **The foot says where it is.** `RunsListFoot` (or the table's own foot that
  composes it): "11–20 of 64" in mono, previous and next as icon buttons that
  disable at either end. A list that fits on one page draws no foot. Its
  placeholder draws the foot's place with bars, never "0 of 0".
- **A page past the end shows the last page**, not an empty list: an address
  kept from a busier week, or a row deleted from the last page.
- **Totals that sum the whole range** (an Analytics card's attended time
  across every session) are the API's aggregate, computed over every row, not
  a sum of the page the browser holds.

## What it replaces

Each list the ledger names is in one of these classes; a pass moves lists to
**paged**:

| Class | What it looks like | Why it is wrong |
| --- | --- | --- |
| **browser-paged** | the API sends the list whole, the browser slices it (`pageOf`, `.slice`) and draws a pager | every row crosses the wire on every change; looks paged and is not |
| **capped** | the handler stops at a constant (`ANALYTICS_MAX_SESSIONS`, `limit: 500`), with or without a "showing the first N" line | the rows past the cap are unreachable, and the totals miss them |
| **fixed limit** | the client asks for `{ limit: 100 }` and draws what comes back | the 101st row is silently gone (the pickers that could not reach a record past the hundredth) |
| **whole** | no limit at all | fine while small, a stall when it is not |

A list that is short by its nature (the agents a host has, a project's
repositories, the efforts) stays **whole** and is named in the ledger's "Whole
by nature" list with why. A picker over a list the workspace grows is not
paged with a foot: it searches on the server (`frontend-ui.md`, "A picker over
a list the workspace grows is an autocomplete"), and the ledger names it under
"Search, not pages".

## A pass

1. **Pick the scope** from the ledger's "Next": one module's lists (the
   Analytics tables, the inbox, a bot's history), so the pull request reviews
   as one idea. A pass that moves an endpoint's shape is a stack: the API
   layer first, the console's second (`steward`, "Stacked pull requests").
2. **Read each list's path**: the screen, the query hook, the repository
   call, the endpoint, the handler, the SQL. The ledger's row says where it
   was; check it is still so.
3. **Move it, by the rules below.** Endpoint first: the schema in
   `packages/shared`, Swagger, `pnpm generate:api-client`, the handler's
   query, its integration test that asks for page two and the page past the
   end. Then the console: the search key, the hook, the foot, the
   placeholder. Then the other clients that read the endpoint (`apps/cli`,
   `apps/mcp`, the bots' tools, `apps/mobile`): an endpoint that now pages
   answers them one page too, so each either pages or asks for what it needs.
4. **Delete what it leaves.** A browser pager with no list left (`pageOf`,
   `AnalyticsPager`), a cap and its `…Truncated` flag and copy, in every
   locale.
5. **Check it on the stack** (`/local-stack`): a workspace with more rows
   than a page and more than the old cap, page two, the last page, a filter
   that narrows to one page, an address past the end.
6. **Record**: the pass's row in `ledger.md`, the lists moved and their class
   before, what moved to "Next" or "Open calls".
7. **Ship**: one `propose` pull request per pass (or one stack), driven by
   `.agents/skills/steward/SKILL.md`, light and dark screenshots of every
   list whose foot changed.

## The rules a move follows

- **The server pages; the browser never slices.** A `.slice` over rows the
  API sent, to make a page, is the bug this campaign removes, wherever it
  sits.
- **One shape on the wire.** Request `page` and `limit`, through
  `paginationSchema.extend(…)` (`packages/shared/src/schemas/pagination.schema.ts`,
  bounds in `PAGINATION`); response `PaginatedResponseDto(item, meta)` with
  `meta` from `toPageMeta` (`@oppenheimer/backend-core`), as `api-config.md`,
  "Validation", already says and `PaginatedUsersResponseDto` answers. No
  `offset` or `pageSize` beside them. A feed read newest first and never
  jumped into (a chat's history) is the one place a cursor is right (the bot conversation's `before`, the sessions
  list's `cursor`), and it says so in its schema.
- **The limit has a maximum the API owns**, checked by the schema
  (`max(100)`), and a client that needs more asks again; it never raises the
  maximum to fit a screen (`edge-cases.md`, "Limits you do not own").
- **The total is the server's.** A count the foot prints, a badge, a "of 64"
  is counted by the query that filters the rows. Never `rows.length` of what
  the browser holds.
- **Aggregates come from the server too.** A card that sums a range sums it
  in SQL over every row, not over a page; a table that moves to pages takes
  its totals off the same endpoint or a sibling one.
- **Order is part of the page.** The sort the list shows is the `ORDER BY`,
  ending on the id so it is total; a sort the person changes is a search key
  like the page, and changing it drops the page.
- **Every state is drawn**: loading (the foot's place held with bars),
  failed (`QueryState.Error` with Try again; a later page's failure beside
  the page still shown), empty the first time, empty after a filter, one
  page (no foot), many pages, and the page past the end.
- **A change in what a list looks like is the user's call**, asked before it
  is built: a page size other than the list's current one, a "Load more" in
  place of a foot, a list that drops its pager. Swapping a browser pager for a
  server one that draws the same foot moves nothing on screen and needs no
  ask.
