---
'@oppenheimer/api': minor
'@oppenheimer/shared': minor
'@oppenheimer/api-client': minor
'@oppenheimer/frontend-consumer': minor
'@oppenheimer/web': minor
'@oppenheimer/translations': patch
---

AI's Tools page ranks and pages on the API: `GET /v1/analytics/tools` sends the tools that grew most and the ones that failed most often, ranked over every tool, instead of the whole list, and `GET /v1/analytics/tools/breakdown` answers one page of every tool and their total.
