---
'@oppenheimer/api': minor
'@oppenheimer/shared': minor
'@oppenheimer/api-client': minor
'@oppenheimer/frontend-consumer': minor
'@oppenheimer/frontend-web': minor
'@oppenheimer/web': minor
'@oppenheimer/translations': patch
---

Analytics' Work tab counts every task the range touches, not the first 2,000, and pages its open milestones on the API: `GET /v1/plan/analytics/milestones` answers one page of every open milestone, late first, with their total, and `GET /v1/plan/analytics` no longer sends `truncated`, `milestones` or `milestonesTruncated`, only `openMilestones`. The pager the Analytics tables use moves to the web kit as `ListPager`, with `listPageOf` and `useSearchPage`.
