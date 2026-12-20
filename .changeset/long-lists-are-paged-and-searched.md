---
"@oppenheimer/api": minor
"@oppenheimer/web": minor
"@oppenheimer/cli": minor
"@oppenheimer/mcp": minor
"@oppenheimer/mobile": patch
"@oppenheimer/shared": minor
"@oppenheimer/frontend-consumer": minor
"@oppenheimer/frontend-core": minor
"@oppenheimer/frontend-web": minor
"@oppenheimer/design-system-web": minor
"@oppenheimer/translations": minor
"@oppenheimer/api-client": minor
---

The projects, milestones, bots and bot groups, and an installation's
repositories and branches are paged and searched on the API. `GET /projects`
and `GET /milestones` answer a keyset page with `q`, `GET /milestones/:id`
reads one, `GET /bots` and `GET /bot-groups` answer a numbered page with `q`,
and `GET /installations/:id/repositories` (with `ids`) and `…/branches` answer
a page the API cuts from GitHub's listing. Each answers `{ data, meta }` where
it answered an array. The console's pickers search the API as the reader
types, say how many more match and when a read failed, and show a picked item
off the page by its id; the sidebars walk a bounded number of pages and say
when they stopped short. `opp projects list` and `opp bots list` take
`--search`; the MCP server's `list_projects` and `list_bots` and the bots'
`list_projects` and `list_bots` take a query and a limit.
