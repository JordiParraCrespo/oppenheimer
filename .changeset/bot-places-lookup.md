---
'@oppenheimer/api': minor
'@oppenheimer/shared': minor
'@oppenheimer/translations': patch
'@oppenheimer/web': patch
'@oppenheimer/api-client': patch
---

Bots can look up local businesses on Google Places (issue #1140).
`places_search` finds the branches of a name with their addresses, and
`place_details` reads the branch the bot resolved: its hours on the date
asked, special hours included. Typed hours such as `PICKUP` stay a separate
schedule, and a named service inside a shop (a carrier's counter) is reported
as unknown until the operator's own page says otherwise. Searches go only
where the person said or shared. Both tools use the workspace's own Google
Places key, added in Settings → Model providers (a new `google_places`
provider); a rate limit is `BOTS_052`. Bots stay within Google's free Places
calls each month (`places_usage`, `GET /v1/places-usage`), so Oppenheimer's
own calls are never billed; the key's row in Settings shows this month's count.
