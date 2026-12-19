---
'@oppenheimer/api': minor
'@oppenheimer/web': minor
'@oppenheimer/cli': minor
'@oppenheimer/mcp': minor
'@oppenheimer/mobile': patch
'@oppenheimer/frontend-mobile': patch
'@oppenheimer/shared': minor
'@oppenheimer/frontend-consumer': minor
'@oppenheimer/frontend-web': minor
'@oppenheimer/design-system-web': minor
'@oppenheimer/translations': minor
'@oppenheimer/api-client': minor
---

The automations, a bot's routines, the watched repositories and the review
sessions are read past their caps. `GET /v1/automations` and `GET
/v1/routines` answer one page with its total, each status pill's count and
the facets, filtered by status, trigger and a search (`q`) in SQL; `GET
/v1/bots/:id/routines` answers a page, and with `order=next` the routines
that run next; `GET /v1/pulls/repositories` takes `watching` and `q` and
answers a page by name; the review-sessions figures count every review of
the period, and their `complete` flag goes. The Automations and Bot routines
tabs page in the address and draw the API's counts; the sidebar, a bot's
Routines tab, Settings → Watched repositories and the phone's list read a
page at a time with Load more; the Runs tab's Automation facet and Watch
repositories search the API and say how many more there are; the Calendar
walks every scheduled automation and says when it could not. `opp
automations list` reads every page and takes `--status` and `--search`; the
MCP server's `list_automations` takes `page`, `limit`, `status` and
`search` and answers the page.
